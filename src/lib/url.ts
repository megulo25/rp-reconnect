import { existsSync } from 'node:fs';
import { join } from 'node:path';

// Prefix a site-relative path with the configured base, so links and assets
// work both on a custom domain and under /<repo>/ on GitHub Pages.
export function url(path = '/'): string {
  const base = import.meta.env.BASE_URL.replace(/\/$/, '');
  if (/^(https?:|mailto:|tel:|#)/.test(path)) return path;
  return `${base}/${path.replace(/^\//, '')}`;
}

export const img = (file: string) => url(`/images/${file}`);

// 800px version from public/images/thumbs/ when one exists, else the original.
export const thumb = (file: string) =>
  existsSync(join(process.cwd(), 'public/images/thumbs', file)) ? url(`/images/thumbs/${file}`) : img(file);
