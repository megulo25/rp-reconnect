import {
  MIN_PASSWORD,
  checkPasswordStrength,
  clientIp,
  createLinkToken,
  createSession,
  currentSession,
  endAllSessions,
  endSession,
  hashPassword,
  lookupLinkToken,
  sessionCookie,
  verifyPassword,
  INVITE_MS,
  RESET_MS,
} from './auth';
import { PAGES, collectStrings, diff, findPage, replaceStrings, slugify, sniffImage, undoEdit, validateShape } from './content';
import { makeStore } from './store';
import { Env, HttpError, User, json, normEmail, now, readJson, textToB64, validEmail } from './util';

type Ctx = { env: Env; req: Request; url: URL; user: User | null; tokenHash: string | null };

async function log(ctx: Ctx, action: string, target: string | null, details?: unknown, who?: { id: number | null; email: string }): Promise<number> {
  const actor = who ?? (ctx.user ? { id: ctx.user.id, email: ctx.user.email } : { id: null, email: '' });
  const res = await ctx.env.DB.prepare(
    'INSERT INTO activity (user_id, user_email, action, target, details, ip, user_agent) VALUES (?, ?, ?, ?, ?, ?, ?)'
  )
    .bind(
      actor.id,
      actor.email,
      action,
      target,
      details === undefined ? null : JSON.stringify(details),
      clientIp(ctx.req),
      (ctx.req.headers.get('user-agent') || '').slice(0, 300)
    )
    .run();
  return Number(res.meta.last_row_id);
}

function requireUser(ctx: Ctx): User {
  if (!ctx.user) throw new HttpError(401, 'Please sign in.');
  return ctx.user;
}
function requireSuperuser(ctx: Ctx): User {
  const user = requireUser(ctx);
  if (user.role !== 'superuser') throw new HttpError(403, 'Only the site owner can do that.');
  return user;
}

const publicUser = (u: User) => ({
  id: u.id,
  email: u.email,
  name: u.name,
  role: u.role,
  status: u.status,
  createdAt: u.created_at,
  lastLoginAt: u.last_login_at,
});

const origin = (ctx: Ctx) => ctx.url.origin;
const linkFor = (ctx: Ctx, token: string) => `${origin(ctx)}/#/set-password?token=${encodeURIComponent(token)}`;

// ---------------------------------------------------------------- auth

async function login(ctx: Ctx) {
  const body = await readJson(ctx.req);
  const email = normEmail(body.email);
  const password = String(body.password ?? '');
  const since = new Date(Date.now() - 15 * 60 * 1000).toISOString();
  const recent = await ctx.env.DB.prepare(
    `SELECT
       SUM(CASE WHEN user_email = ? THEN 1 ELSE 0 END) AS byEmail,
       SUM(CASE WHEN ip = ? THEN 1 ELSE 0 END) AS byIp
     FROM activity WHERE action = 'login_failed' AND at > ?`
  )
    .bind(email, clientIp(ctx.req), since)
    .first<{ byEmail: number | null; byIp: number | null }>();
  if ((recent?.byEmail ?? 0) >= 5 || (recent?.byIp ?? 0) >= 20) {
    throw new HttpError(429, 'Too many sign-in attempts. Wait 15 minutes and try again.');
  }

  const user = await ctx.env.DB.prepare('SELECT * FROM users WHERE email = ?').bind(email).first<User>();
  const ok = await verifyPassword(password, user?.password_hash ?? null);
  if (!user || !ok || user.status !== 'active') {
    await log(ctx, 'login_failed', email, { reason: !user ? 'unknown email' : !ok ? 'wrong password' : `account ${user.status}` }, {
      id: user?.id ?? null,
      email,
    });
    throw new HttpError(401, 'That email and password don’t match an active account.');
  }
  const cookie = await createSession(ctx.env, ctx.req, user.id);
  await ctx.env.DB.prepare('UPDATE users SET last_login_at = ? WHERE id = ?').bind(now(), user.id).run();
  ctx.user = user;
  await log(ctx, 'login', null);
  return json({ user: publicUser(user) }, 200, { 'set-cookie': cookie });
}

async function logout(ctx: Ctx) {
  if (ctx.tokenHash) {
    await endSession(ctx.env, ctx.tokenHash);
    await log(ctx, 'logout', null);
  }
  return json({ ok: true }, 200, { 'set-cookie': sessionCookie(ctx.req, '', 0) });
}

async function tokenInfo(ctx: Ctx) {
  const t = await lookupLinkToken(ctx.env, ctx.url.searchParams.get('token') || '');
  if (!t) throw new HttpError(404, 'This link has expired or was already used. Ask the site owner for a new one.');
  return json({ email: t.email, name: t.name, purpose: t.purpose, minLength: MIN_PASSWORD });
}

async function setPassword(ctx: Ctx) {
  const body = await readJson(ctx.req);
  const password = checkPasswordStrength(body.password);

  if (body.token) {
    const t = await lookupLinkToken(ctx.env, String(body.token));
    if (!t) throw new HttpError(404, 'This link has expired or was already used. Ask the site owner for a new one.');
    const name = String(body.name ?? t.name ?? '').trim().slice(0, 80);
    await ctx.env.DB.batch([
      ctx.env.DB.prepare("UPDATE users SET password_hash = ?, status = 'active', name = ? WHERE id = ?").bind(
        await hashPassword(password),
        name,
        t.user_id
      ),
      ctx.env.DB.prepare('UPDATE tokens SET used_at = ? WHERE token_hash = ?').bind(now(), t.token_hash),
      ctx.env.DB.prepare('DELETE FROM sessions WHERE user_id = ?').bind(t.user_id),
    ]);
    const cookie = await createSession(ctx.env, ctx.req, t.user_id);
    const user = (await ctx.env.DB.prepare('SELECT * FROM users WHERE id = ?').bind(t.user_id).first<User>())!;
    ctx.user = user;
    await log(ctx, t.purpose === 'invite' ? 'account_activated' : 'password_reset', null);
    await ctx.env.DB.prepare('UPDATE users SET last_login_at = ? WHERE id = ?').bind(now(), user.id).run();
    return json({ user: publicUser(user) }, 200, { 'set-cookie': cookie });
  }

  const user = requireUser(ctx);
  if (!(await verifyPassword(String(body.currentPassword ?? ''), user.password_hash))) {
    await log(ctx, 'password_change_failed', null);
    throw new HttpError(400, 'Your current password is incorrect.');
  }
  await ctx.env.DB.prepare('UPDATE users SET password_hash = ? WHERE id = ?').bind(await hashPassword(password), user.id).run();
  await endAllSessions(ctx.env, user.id, ctx.tokenHash ?? undefined);
  await log(ctx, 'password_changed', null);
  return json({ ok: true });
}

// ---------------------------------------------------------------- content

async function listPages(ctx: Ctx) {
  requireUser(ctx);
  return json({ pages: PAGES.map(({ id, title, url }) => ({ id, title, url })), siteUrl: ctx.env.SITE_URL.replace(/\/$/, '') });
}

async function getPage(ctx: Ctx, id: string) {
  requireUser(ctx);
  const page = findPage(id);
  const { text, sha } = await makeStore(ctx.env).readText(page.path);
  return json({ id: page.id, title: page.title, url: page.url, templates: page.templates ?? {}, content: JSON.parse(text), sha });
}

interface Upload {
  id: string;
  name: string;
  full: string; // base64
  thumb?: string | null; // base64, ~800px wide
}

async function savePage(ctx: Ctx, id: string) {
  const user = requireUser(ctx);
  const page = findPage(id);
  const body = await readJson<{ content: any; sha: string; uploads?: Upload[] }>(ctx.req, 40_000_000);
  const store = makeStore(ctx.env);
  const current = await store.readText(page.path);
  if (current.sha !== body.sha) {
    throw new HttpError(409, 'Someone else saved this page while you were editing. Reload it to get their changes, then make your edits again.');
  }
  const prev = JSON.parse(current.text);
  validateShape(prev, body.content, page);

  // Name and stage uploaded images, then point the content at their final names.
  const uploads = (body.uploads ?? []).slice(0, 30);
  const used = collectStrings(body.content);
  const files = [];
  const renames = new Map<string, string>();
  const stamp = new Date().toISOString().slice(0, 10);
  for (const u of uploads) {
    const placeholder = `upload:${u.id}`;
    if (!used.has(placeholder)) continue; // picked, then replaced again before saving
    const full = sniffImage(u.full);
    const file = `uploads/${stamp}-${slugify(String(u.name || ''))}-${crypto.randomUUID().slice(0, 6)}.${full.ext}`;
    files.push({ path: `public/images/${file}`, contentB64: u.full });
    if (u.thumb) {
      sniffImage(u.thumb);
      files.push({ path: `public/images/thumbs/${file}`, contentB64: u.thumb });
    }
    renames.set(placeholder, file);
  }
  const next = replaceStrings(body.content, renames);
  if ([...collectStrings(next)].some((s) => s.startsWith('upload:'))) throw new HttpError(400, 'An image upload was missing. Pick the image again.');

  const changes = diff(prev, next);
  if (!changes.length && !files.length) return json({ ok: true, unchanged: true, sha: current.sha });

  const text = JSON.stringify(next, null, 2) + '\n';
  files.push({ path: page.path, contentB64: textToB64(text) });
  const who = user.name || user.email.split('@')[0];
  const commit = await store.commit(files, `Update ${page.title} (site admin: ${who})`, { path: page.path, sha: body.sha });
  await log(ctx, 'content_updated', page.title, {
    page: page.id,
    changes: changes.slice(0, 100),
    moreChanges: Math.max(0, changes.length - 100),
    images: [...renames.values()],
    commit: commit.sha,
    commitUrl: commit.url,
  });
  const fresh = await store.readText(page.path).catch(() => null);
  return json({ ok: true, commit, content: next, sha: fresh?.sha ?? null, changes: changes.length });
}

async function listImages(ctx: Ctx) {
  requireUser(ctx);
  const images = await makeStore(ctx.env).listImages();
  return json({ images: images.sort((a, b) => (a.startsWith('uploads/') === b.startsWith('uploads/') ? a.localeCompare(b) : a.startsWith('uploads/') ? -1 : 1)) });
}

async function rawImage(ctx: Ctx) {
  requireUser(ctx);
  const name = ctx.url.searchParams.get('name') || '';
  if (!/^(?!.*\.\.)[\w][\w./-]*\.(jpe?g|png|webp|gif|avif|svg)$/i.test(name)) throw new HttpError(400, 'Bad image name.');
  const res = await makeStore(ctx.env).readRaw(`public/images/${name}`);
  if (!res) throw new HttpError(404, 'Image not found.');
  const ext = name.split('.').pop()!.toLowerCase();
  const type = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif', avif: 'image/avif', svg: 'image/svg+xml' }[ext]!;
  return new Response(res.body, {
    headers: { 'content-type': type, 'cache-control': 'private, max-age=300', 'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'", 'x-content-type-options': 'nosniff' },
  });
}

async function deployStatus(ctx: Ctx) {
  requireUser(ctx);
  const sha = ctx.url.searchParams.get('sha') || '';
  if (!/^[\w-]{6,64}$/.test(sha)) throw new HttpError(400, 'Bad commit.');
  return json(await makeStore(ctx.env).deployStatus(sha));
}

// ---------------------------------------------------------------- users (superuser only)

async function listUsers(ctx: Ctx) {
  requireSuperuser(ctx);
  const { results } = await ctx.env.DB.prepare('SELECT * FROM users ORDER BY role DESC, created_at').all<User>();
  return json({ users: results.map(publicUser) });
}

async function createUser(ctx: Ctx) {
  requireSuperuser(ctx);
  const body = await readJson(ctx.req);
  const email = normEmail(body.email);
  const name = String(body.name ?? '').trim().slice(0, 80);
  if (!validEmail(email)) throw new HttpError(400, 'Enter a valid email address.');
  const exists = await ctx.env.DB.prepare('SELECT id FROM users WHERE email = ?').bind(email).first();
  if (exists) throw new HttpError(409, 'There is already an account for that email.');
  const created = await ctx.env.DB.prepare(
    "INSERT INTO users (email, name, role, status, created_by) VALUES (?, ?, 'admin', 'invited', ?) RETURNING *"
  )
    .bind(email, name, ctx.user!.id)
    .first<User>();
  const token = await createLinkToken(ctx.env, created!.id, 'invite');
  await log(ctx, 'user_created', email, { name, role: 'admin' });
  return json({ user: publicUser(created!), link: linkFor(ctx, token), expiresInDays: INVITE_MS / 86_400_000 });
}

async function targetUser(ctx: Ctx, id: string) {
  const user = await ctx.env.DB.prepare('SELECT * FROM users WHERE id = ?').bind(Number(id)).first<User>();
  if (!user) throw new HttpError(404, 'No such account.');
  if (user.role === 'superuser') throw new HttpError(403, 'The owner account can’t be changed here.');
  return user;
}

async function updateUser(ctx: Ctx, id: string) {
  requireSuperuser(ctx);
  const user = await targetUser(ctx, id);
  const body = await readJson(ctx.req);
  if (body.status === 'disabled' || body.status === 'enabled') {
    const status = body.status === 'disabled' ? 'disabled' : user.password_hash ? 'active' : 'invited';
    await ctx.env.DB.prepare('UPDATE users SET status = ? WHERE id = ?').bind(status, user.id).run();
    if (status === 'disabled') await endAllSessions(ctx.env, user.id);
    await log(ctx, status === 'disabled' ? 'user_disabled' : 'user_enabled', user.email);
  }
  if (typeof body.name === 'string') {
    await ctx.env.DB.prepare('UPDATE users SET name = ? WHERE id = ?').bind(body.name.trim().slice(0, 80), user.id).run();
    await log(ctx, 'user_renamed', user.email, { from: user.name, to: body.name.trim().slice(0, 80) });
  }
  const fresh = await ctx.env.DB.prepare('SELECT * FROM users WHERE id = ?').bind(user.id).first<User>();
  return json({ user: publicUser(fresh!) });
}

async function userLink(ctx: Ctx, id: string) {
  requireSuperuser(ctx);
  const user = await targetUser(ctx, id);
  if (user.status === 'disabled') throw new HttpError(400, 'Turn the account back on first.');
  const purpose = user.password_hash ? 'reset' : 'invite';
  const token = await createLinkToken(ctx.env, user.id, purpose);
  await log(ctx, purpose === 'reset' ? 'password_reset_link_created' : 'invite_link_created', user.email);
  return json({ link: linkFor(ctx, token), expiresInDays: (purpose === 'reset' ? RESET_MS : INVITE_MS) / 86_400_000 });
}

async function deleteUser(ctx: Ctx, id: string) {
  requireSuperuser(ctx);
  const user = await targetUser(ctx, id);
  await ctx.env.DB.prepare('DELETE FROM users WHERE id = ?').bind(user.id).run();
  await log(ctx, 'user_deleted', user.email);
  return json({ ok: true });
}

// ---------------------------------------------------------------- activity (superuser only)

async function listActivity(ctx: Ctx) {
  const viewer = requireUser(ctx);
  const owner = viewer.role === 'superuser';
  const p = ctx.url.searchParams;
  const where: string[] = [];
  const args: unknown[] = [];
  if (p.get('before')) {
    where.push('id < ?');
    args.push(Number(p.get('before')));
  }
  if (p.get('user')) {
    where.push('user_email = ?');
    args.push(normEmail(p.get('user')));
  }
  if (p.get('action')) {
    where.push('action = ?');
    args.push(p.get('action'));
  }
  if (p.get('page')) {
    where.push("json_extract(details, '$.page') = ?");
    args.push(p.get('page'));
  }
  const limit = Math.min(Number(p.get('limit')) || 50, 200);
  const { results } = await ctx.env.DB.prepare(
    `SELECT id, at, user_email AS userEmail, action, target, details, ip, user_agent AS userAgent, reverted_by AS revertedBy FROM activity
     ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY id DESC LIMIT ?`
  )
    .bind(...args, limit + 1)
    .all<any>();
  // IP addresses and browsers are only shown to the owner.
  const items = results
    .slice(0, limit)
    .map((r) => ({ ...r, details: r.details ? JSON.parse(r.details) : null, ...(owner ? {} : { ip: null, userAgent: null }) }));
  const { results: people } = await ctx.env.DB.prepare(
    "SELECT DISTINCT user_email AS email FROM activity WHERE user_email != '' ORDER BY user_email"
  ).all<{ email: string }>();
  return json({ items, more: results.length > limit, people: people.map((p) => p.email) });
}

// ---------------------------------------------------------------- revert (any signed-in user)

async function planRevert(ctx: Ctx, id: string) {
  requireUser(ctx);
  const entry = await ctx.env.DB.prepare('SELECT * FROM activity WHERE id = ?').bind(Number(id)).first<any>();
  if (!entry || !['content_updated', 'content_reverted'].includes(entry.action)) throw new HttpError(404, 'That entry isn’t a page change.');
  const details = JSON.parse(entry.details || '{}');
  if (!details.commit) throw new HttpError(400, 'That change can’t be reverted.');
  const page = findPage(details.page);
  const store = makeStore(ctx.env);
  const [versions, current] = await Promise.all([store.readSaveVersions(page.path, details.commit), store.readText(page.path)]);
  const now = JSON.parse(current.text);
  const { result, conflicts } = undoEdit(JSON.parse(versions.before), JSON.parse(versions.after), now);
  validateShape(now, result, page);
  return { entry, details, page, store, current, now, result, conflicts, changes: diff(now, result) };
}

async function previewRevert(ctx: Ctx, id: string) {
  const plan = await planRevert(ctx, id);
  return json({
    page: { id: plan.page.id, title: plan.page.title },
    by: plan.entry.user_email,
    at: plan.entry.at,
    changes: plan.changes,
    conflicts: plan.conflicts,
    alreadyReverted: !!plan.entry.reverted_by,
    sha: plan.current.sha,
  });
}

async function applyRevert(ctx: Ctx, id: string) {
  const user = requireUser(ctx);
  const body = await readJson(ctx.req);
  const plan = await planRevert(ctx, id);
  if (body.sha !== plan.current.sha) throw new HttpError(409, 'The page changed after you opened this. Close it and try again.');
  if (!plan.changes.length) {
    throw new HttpError(
      400,
      plan.conflicts.length && !plan.entry.reverted_by
        ? 'Everything in that change has been edited again since, so there’s nothing left to revert. Edit the page directly instead.'
        : 'That change has already been undone.'
    );
  }
  const text = JSON.stringify(plan.result, null, 2) + '\n';
  const who = user.name || user.email.split('@')[0];
  const when = new Date(plan.entry.at).toISOString().slice(0, 16).replace('T', ' ');
  const commit = await plan.store.commit(
    [{ path: plan.page.path, contentB64: textToB64(text) }],
    `Revert ${plan.page.title} change by ${plan.entry.user_email.split('@')[0]} from ${when} UTC (site admin: ${who})`,
    { path: plan.page.path, sha: plan.current.sha }
  );
  const logId = await log(ctx, 'content_reverted', plan.page.title, {
    page: plan.page.id,
    revertOf: plan.entry.id,
    revertOfUser: plan.entry.user_email,
    revertOfAt: plan.entry.at,
    changes: plan.changes.slice(0, 100),
    moreChanges: Math.max(0, plan.changes.length - 100),
    skipped: plan.conflicts,
    commit: commit.sha,
    commitUrl: commit.url,
  });
  await ctx.env.DB.prepare('UPDATE activity SET reverted_by = ? WHERE id = ?').bind(logId, plan.entry.id).run();
  return json({ ok: true, commit, changes: plan.changes.length, skipped: plan.conflicts });
}

// ---------------------------------------------------------------- router

const routes: [string, RegExp, (ctx: Ctx, ...params: string[]) => Promise<Response>][] = [
  ['POST', /^\/api\/login$/, login],
  ['POST', /^\/api\/logout$/, logout],
  ['GET', /^\/api\/me$/, async (ctx) => json({ user: publicUser(requireUser(ctx)) })],
  ['GET', /^\/api\/token$/, tokenInfo],
  ['POST', /^\/api\/password$/, setPassword],
  ['GET', /^\/api\/pages$/, listPages],
  ['GET', /^\/api\/pages\/([\w-]+)$/, getPage],
  ['PUT', /^\/api\/pages\/([\w-]+)$/, savePage],
  ['GET', /^\/api\/images$/, listImages],
  ['GET', /^\/api\/image$/, rawImage],
  ['GET', /^\/api\/deploy-status$/, deployStatus],
  ['GET', /^\/api\/users$/, listUsers],
  ['POST', /^\/api\/users$/, createUser],
  ['PATCH', /^\/api\/users\/(\d+)$/, updateUser],
  ['POST', /^\/api\/users\/(\d+)\/link$/, userLink],
  ['DELETE', /^\/api\/users\/(\d+)$/, deleteUser],
  ['GET', /^\/api\/activity$/, listActivity],
  ['GET', /^\/api\/activity\/(\d+)\/revert$/, previewRevert],
  ['POST', /^\/api\/activity\/(\d+)\/revert$/, applyRevert],
];

function securityHeaders(res: Response, env: Env): Response {
  const out = new Response(res.body, res);
  const site = (() => {
    try {
      return new URL(env.SITE_URL).origin;
    } catch {
      return '';
    }
  })();
  if (!out.headers.has('content-security-policy')) {
    out.headers.set(
      'content-security-policy',
      `default-src 'self'; img-src 'self' data: blob: ${site}; style-src 'self'; script-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'`
    );
  }
  out.headers.set('x-frame-options', 'DENY');
  out.headers.set('x-content-type-options', 'nosniff');
  out.headers.set('referrer-policy', 'no-referrer');
  out.headers.set('x-robots-tag', 'noindex, nofollow');
  return out;
}

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url);
    if (!url.pathname.startsWith('/api/')) return securityHeaders(await env.ASSETS.fetch(req), env);

    try {
      // Every write must come from this admin's own pages: a cross-site form
      // can't set this header, and the browser blocks cross-origin fetches
      // that do (no CORS is offered).
      if (req.method !== 'GET' && req.headers.get('x-admin-request') !== '1') throw new HttpError(403, 'Forbidden.');
      const session = await currentSession(env, req);
      const ctx: Ctx = { env, req, url, user: session?.user ?? null, tokenHash: session?.tokenHash ?? null };
      for (const [method, re, handler] of routes) {
        const m = url.pathname.match(re);
        if (m && req.method === method) return securityHeaders(await handler(ctx, ...m.slice(1)), env);
      }
      throw new HttpError(404, 'Not found.');
    } catch (err) {
      if (err instanceof HttpError) return securityHeaders(json({ error: err.message }, err.status), env);
      console.error(err);
      return securityHeaders(json({ error: 'Something went wrong on our side. Nothing was saved.' }, 500), env);
    }
  },
};
