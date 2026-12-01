import { Env, HttpError, User, b64ToBytes, bytesToB64, isoIn, now, randomToken, sha256Hex } from './util';

// PBKDF2-SHA256 at the highest iteration count Workers allows.
const ITERATIONS = 100_000;
const SESSION_MS = 12 * 60 * 60 * 1000;
export const INVITE_MS = 7 * 24 * 60 * 60 * 1000;
export const RESET_MS = 24 * 60 * 60 * 1000;
export const MIN_PASSWORD = 12;

async function pbkdf2(password: string, salt: Uint8Array, iterations: number): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations }, key, 256);
  return new Uint8Array(bits);
}

export async function hashPassword(password: string): Promise<string> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const hash = await pbkdf2(password, salt, ITERATIONS);
  return `pbkdf2$${ITERATIONS}$${bytesToB64(salt)}$${bytesToB64(hash)}`;
}

// Used when the email is unknown, so a miss takes as long as a wrong password.
const DUMMY_HASH = `pbkdf2$${ITERATIONS}$AAAAAAAAAAAAAAAAAAAAAA==$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=`;

export async function verifyPassword(password: string, stored: string | null): Promise<boolean> {
  const [scheme, iter, saltB64, hashB64] = (stored || DUMMY_HASH).split('$');
  if (scheme !== 'pbkdf2') return false;
  const expected = b64ToBytes(hashB64);
  const actual = await pbkdf2(password, b64ToBytes(saltB64), Number(iter));
  const equal = actual.length === expected.length && crypto.subtle.timingSafeEqual(actual, expected);
  return equal && !!stored;
}

export function checkPasswordStrength(password: unknown): string {
  const p = String(password ?? '');
  if (p.length < MIN_PASSWORD) throw new HttpError(400, `Use at least ${MIN_PASSWORD} characters.`);
  if (p.length > 200) throw new HttpError(400, 'That password is too long.');
  return p;
}

const COOKIE = 'rp_admin';
const cookieName = (secure: boolean) => (secure ? `__Host-${COOKIE}` : COOKIE);
const isSecure = (req: Request) => new URL(req.url).protocol === 'https:';

export function sessionCookie(req: Request, token: string, maxAgeSec: number): string {
  const secure = isSecure(req);
  return [
    `${cookieName(secure)}=${token}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Strict',
    secure ? 'Secure' : '',
    `Max-Age=${maxAgeSec}`,
  ]
    .filter(Boolean)
    .join('; ');
}

function readCookie(req: Request): string | null {
  const name = cookieName(isSecure(req));
  for (const part of (req.headers.get('cookie') || '').split(/;\s*/)) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i) === name) return part.slice(i + 1);
  }
  return null;
}

export async function createSession(env: Env, req: Request, userId: number): Promise<string> {
  const token = randomToken();
  await env.DB.prepare(
    'INSERT INTO sessions (token_hash, user_id, expires_at, ip, user_agent) VALUES (?, ?, ?, ?, ?)'
  )
    .bind(await sha256Hex(token), userId, isoIn(SESSION_MS), clientIp(req), (req.headers.get('user-agent') || '').slice(0, 300))
    .run();
  return sessionCookie(req, token, SESSION_MS / 1000);
}

export async function currentSession(env: Env, req: Request): Promise<{ user: User; tokenHash: string } | null> {
  const token = readCookie(req);
  if (!token) return null;
  const tokenHash = await sha256Hex(token);
  const user = await env.DB.prepare(
    `SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id
     WHERE s.token_hash = ? AND s.expires_at > ? AND u.status = 'active'`
  )
    .bind(tokenHash, now())
    .first<User>();
  return user ? { user, tokenHash } : null;
}

export async function endSession(env: Env, tokenHash: string) {
  await env.DB.prepare('DELETE FROM sessions WHERE token_hash = ?').bind(tokenHash).run();
}

export async function endAllSessions(env: Env, userId: number, exceptHash?: string) {
  await env.DB.prepare('DELETE FROM sessions WHERE user_id = ? AND token_hash != ?').bind(userId, exceptHash ?? '').run();
}

/** Creates a one-time set-password link token. Earlier unused links for the user stop working. */
export async function createLinkToken(env: Env, userId: number, purpose: 'invite' | 'reset'): Promise<string> {
  const token = randomToken();
  await env.DB.batch([
    env.DB.prepare('DELETE FROM tokens WHERE user_id = ? AND used_at IS NULL').bind(userId),
    env.DB.prepare('INSERT INTO tokens (token_hash, user_id, purpose, expires_at) VALUES (?, ?, ?, ?)').bind(
      await sha256Hex(token),
      userId,
      purpose,
      isoIn(purpose === 'invite' ? INVITE_MS : RESET_MS)
    ),
  ]);
  return token;
}

export async function lookupLinkToken(env: Env, token: string) {
  return env.DB.prepare(
    `SELECT t.token_hash, t.purpose, u.id AS user_id, u.email, u.name, u.status
     FROM tokens t JOIN users u ON u.id = t.user_id
     WHERE t.token_hash = ? AND t.used_at IS NULL AND t.expires_at > ? AND u.status != 'disabled'`
  )
    .bind(await sha256Hex(String(token || '')), now())
    .first<{ token_hash: string; purpose: string; user_id: number; email: string; name: string; status: string }>();
}

export const clientIp = (req: Request) => req.headers.get('cf-connecting-ip') || req.headers.get('x-forwarded-for') || '';
