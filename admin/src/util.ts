export interface Env {
  DB: D1Database;
  ASSETS: Fetcher;
  SITE_URL: string;
  SUPERUSER_EMAIL: string;
  GITHUB_REPO: string;
  GITHUB_BRANCH: string;
  CONTENT_STORE: 'github' | 'local';
  GITHUB_TOKEN?: string;
}

export type Role = 'superuser' | 'admin';
export interface User {
  id: number;
  email: string;
  name: string;
  role: Role;
  status: 'invited' | 'active' | 'disabled';
  password_hash: string | null;
  created_at: string;
  last_login_at: string | null;
}

export class HttpError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

export const json = (data: unknown, status = 200, headers: HeadersInit = {}) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...headers },
  });

const enc = new TextEncoder();

export function bytesToB64(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}
export function b64ToBytes(b64: string): Uint8Array {
  const s = atob(b64.replace(/\s/g, ''));
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}
export const textToB64 = (text: string) => bytesToB64(enc.encode(text));
export const b64ToText = (b64: string) => new TextDecoder().decode(b64ToBytes(b64));

export function randomToken(bytes = 32): string {
  return bytesToB64(crypto.getRandomValues(new Uint8Array(bytes)))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

export async function sha256Hex(input: string | Uint8Array): Promise<string> {
  const data = typeof input === 'string' ? enc.encode(input) : input;
  const digest = await crypto.subtle.digest('SHA-256', data);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export const isoIn = (ms: number) => new Date(Date.now() + ms).toISOString();
export const now = () => new Date().toISOString();

export async function readJson<T = any>(req: Request, maxBytes = 1_000_000): Promise<T> {
  const len = Number(req.headers.get('content-length') || 0);
  if (len > maxBytes) throw new HttpError(413, 'That upload is too large.');
  const text = await req.text();
  if (text.length > maxBytes) throw new HttpError(413, 'That upload is too large.');
  try {
    return JSON.parse(text);
  } catch {
    throw new HttpError(400, 'Invalid request body.');
  }
}

export const normEmail = (email: unknown) => String(email ?? '').trim().toLowerCase();
export const validEmail = (email: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) && email.length <= 254;
