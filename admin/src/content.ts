// The editable files, and checks that an edit keeps each file's shape so the
// site build can't be broken from the admin.
import { HttpError, b64ToBytes } from './util';

export interface PageDef {
  id: string;
  title: string;
  path: string; // repo path of the JSON file
  url: string; // where it shows on the site
  /** Blank item used when adding to a list that may be empty, keyed by list name. */
  templates?: Record<string, unknown>;
}

export const PAGES: PageDef[] = [
  { id: 'home', title: 'Home', path: 'src/content/home.json', url: '/' },
  { id: 'our-mission', title: 'Our Mission', path: 'src/content/our-mission.json', url: '/our-mission/' },
  { id: 'meet-our-founders', title: 'Meet Our Founders', path: 'src/content/meet-our-founders.json', url: '/meet-our-founders/' },
  { id: 'programs', title: 'Programs', path: 'src/content/programs.json', url: '/programs/' },
  { id: 'partners', title: 'Partners', path: 'src/content/partners.json', url: '/partners/' },
  {
    id: 'events',
    title: 'Events',
    path: 'src/content/events.json',
    url: '/events/',
    templates: { events: { title: '', start: '', end: '', location: '', description: '', link: '' } },
  },
  { id: 'volunteer', title: 'Volunteer', path: 'src/content/volunteer.json', url: '/volunteer/' },
  { id: 'newsletter', title: 'Newsletter Sign-Up', path: 'src/content/newsletter.json', url: '/newsletter-sign-up/' },
  { id: 'contact-us', title: 'Contact Us', path: 'src/content/contact-us.json', url: '/contact-us/' },
  { id: 'insights-articles', title: 'Insights: All Articles', path: 'src/content/insights-articles.json', url: '/insights/all-articles/' },
  { id: 'insights-teachings', title: 'Insights: Teachings', path: 'src/content/insights-teachings.json', url: '/insights/teachings/' },
  { id: 'insights-submit', title: 'Insights: Submit', path: 'src/content/insights-submit.json', url: '/insights/submit/' },
  { id: 'site', title: 'Site-wide (header, footer, mailing list, 404)', path: 'src/content/site.json', url: '/' },
];

export const findPage = (id: string) => {
  const page = PAGES.find((p) => p.id === id);
  if (!page) throw new HttpError(404, 'Unknown page.');
  return page;
};

const MAX_STRING = 20_000;
const IMAGE_KEY = /(image|photo|logo|icon|poster|emblem|background)s?$/i;
export const isImageKey = (key: string) => IMAGE_KEY.test(key) && !/alt$/i.test(key);
const IMAGE_VALUE = /^(?!.*\.\.)[\w][\w./-]*\.(jpe?g|png|webp|gif|avif|svg)$/i;

type Json = null | boolean | number | string | Json[] | { [k: string]: Json };

/**
 * Checks `next` has the same structure as `prev`: objects keep exactly the same
 * keys, arrays hold items shaped like the existing ones (or the page's
 * template), and every leaf keeps its type.
 */
export function validateShape(prev: Json, next: Json, page: PageDef, path = '', key = ''): void {
  const where = path || 'The page';
  if (Array.isArray(prev)) {
    if (!Array.isArray(next)) throw new HttpError(400, `${where} must be a list.`);
    if (next.length > 200) throw new HttpError(400, `${where} has too many items.`);
    const model = (prev[0] ?? page.templates?.[key] ?? null) as Json;
    next.forEach((item, i) => {
      if (model === null) {
        if (typeof item !== 'string') throw new HttpError(400, `${where}[${i}] must be text.`);
        checkString(item, `${where}[${i}]`, key);
      } else validateShape(model, item, page, `${where}[${i}]`, key);
    });
    return;
  }
  if (prev && typeof prev === 'object') {
    if (!next || typeof next !== 'object' || Array.isArray(next)) throw new HttpError(400, `${where} must be a group of fields.`);
    const a = Object.keys(prev).sort().join(',');
    const b = Object.keys(next).sort().join(',');
    if (a !== b) throw new HttpError(400, `${where} has different fields than expected.`);
    for (const k of Object.keys(prev)) validateShape(prev[k], next[k], page, path ? `${path}.${k}` : k, k);
    return;
  }
  if (typeof prev !== typeof next) throw new HttpError(400, `${where} has the wrong type.`);
  if (typeof next === 'string') checkString(next, where, key);
}

function checkString(value: string, where: string, key: string) {
  if (value.length > MAX_STRING) throw new HttpError(400, `${where} is too long.`);
  if (isImageKey(key) && value && !IMAGE_VALUE.test(value) && !value.startsWith('upload:'))
    throw new HttpError(400, `${where} is not a valid image file name.`);
}

/** Flat list of what changed, for the activity log. */
export function diff(prev: Json, next: Json, path = ''): { path: string; from: string; to: string }[] {
  const flat = (v: Json, p: string, out: Map<string, string>) => {
    if (v && typeof v === 'object') {
      for (const [k, child] of Object.entries(v)) flat(child as Json, p ? `${p}.${k}` : k, out);
      if (Array.isArray(v) && v.length === 0) out.set(p, '(empty list)');
    } else out.set(p, String(v ?? ''));
    return out;
  };
  const a = flat(prev, path, new Map());
  const b = flat(next, path, new Map());
  const cut = (s: string) => (s.length > 400 ? `${s.slice(0, 400)}…` : s);
  const changes: { path: string; from: string; to: string }[] = [];
  for (const k of new Set([...a.keys(), ...b.keys()])) {
    const from = a.get(k);
    const to = b.get(k);
    if (from === to) continue;
    if (from === undefined || to === undefined) {
      changes.push({ path: k, from: from === undefined ? '(none)' : cut(from), to: to === undefined ? '(none)' : cut(to) });
      continue;
    }
    // For long text, keep only the part that changed plus a little context.
    let start = 0;
    while (start < from.length && start < to.length && from[start] === to[start]) start++;
    let end = 0;
    while (end < from.length - start && end < to.length - start && from[from.length - 1 - end] === to[to.length - 1 - end]) end++;
    const ctx = 60;
    const pre = start > ctx ? '…' : '';
    const post = end > ctx ? '…' : '';
    const s0 = Math.max(0, start - ctx);
    const clip = (t: string) => cut(pre + t.slice(s0, t.length - Math.max(0, end - ctx)) + post);
    changes.push({ path: k, from: clip(from), to: clip(to) });
  }
  return changes;
}

/** Replaces every exact string `from` with `to` anywhere in the value. */
export function replaceStrings(value: Json, map: Map<string, string>): Json {
  if (typeof value === 'string') return map.get(value) ?? value;
  if (Array.isArray(value)) return value.map((v) => replaceStrings(v, map));
  if (value && typeof value === 'object')
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, replaceStrings(v, map)]));
  return value;
}

export function collectStrings(value: Json, out = new Set<string>()): Set<string> {
  if (typeof value === 'string') out.add(value);
  else if (value && typeof value === 'object') Object.values(value).forEach((v) => collectStrings(v as Json, out));
  return out;
}

const MAX_IMAGE_BYTES = 10 * 1024 * 1024;

/** Checks an uploaded image by its first bytes and returns its file extension. */
export function sniffImage(b64: string): { ext: string; bytes: number } {
  let bytes: Uint8Array;
  try {
    bytes = b64ToBytes(b64);
  } catch {
    throw new HttpError(400, 'An uploaded image could not be read.');
  }
  if (bytes.length > MAX_IMAGE_BYTES) throw new HttpError(413, 'Images must be under 10 MB.');
  const h = (i: number) => bytes[i];
  if (h(0) === 0xff && h(1) === 0xd8 && h(2) === 0xff) return { ext: 'jpg', bytes: bytes.length };
  if (h(0) === 0x89 && h(1) === 0x50 && h(2) === 0x4e && h(3) === 0x47) return { ext: 'png', bytes: bytes.length };
  if (String.fromCharCode(...bytes.subarray(0, 4)) === 'RIFF' && String.fromCharCode(...bytes.subarray(8, 12)) === 'WEBP')
    return { ext: 'webp', bytes: bytes.length };
  if (String.fromCharCode(...bytes.subarray(0, 4)) === 'GIF8') return { ext: 'gif', bytes: bytes.length };
  throw new HttpError(400, 'Uploads must be JPEG, PNG, WebP or GIF images.');
}

export const slugify = (name: string) =>
  name
    .replace(/\.[^.]*$/, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40) || 'image';

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const isObj = (v: unknown): v is Record<string, Json> => !!v && typeof v === 'object' && !Array.isArray(v);

/**
 * Undoes one save (`before` → `after`) on top of the page as it is now.
 * Fields that were changed again since that save are left alone and
 * reported as conflicts, so a revert never wipes out later edits.
 */
export function undoEdit(before: Json, after: Json, current: Json, path = ''): { result: Json; conflicts: string[] } {
  if (same(before, after) || same(current, before)) return { result: current, conflicts: [] };
  if (same(current, after)) return { result: before, conflicts: [] };
  const conflicts: string[] = [];
  if (isObj(before) && isObj(after) && isObj(current)) {
    const keys = Object.keys(current);
    if (same(Object.keys(before).sort(), [...keys].sort()) && same(Object.keys(after).sort(), [...keys].sort())) {
      const result: Record<string, Json> = {};
      for (const k of keys) {
        const r = undoEdit(before[k], after[k], current[k], path ? `${path}.${k}` : k);
        result[k] = r.result;
        conflicts.push(...r.conflicts);
      }
      return { result, conflicts };
    }
  }
  if (Array.isArray(before) && Array.isArray(after) && Array.isArray(current) && before.length === after.length && after.length === current.length) {
    const result = current.map((c, i) => {
      const r = undoEdit(before[i], after[i], c, `${path}.${i}`);
      conflicts.push(...r.conflicts);
      return r.result;
    });
    return { result, conflicts };
  }
  return { result: current, conflicts: [path || '(whole page)'] };
}
