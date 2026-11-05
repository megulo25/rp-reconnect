// @ts-check
import { defineConfig } from 'astro/config';

// SITE / BASE:
// - Custom domain (rp-reconnect.org) → SITE=https://rp-reconnect.org, BASE=/
// - Project page (user.github.io/repo) → SITE=https://user.github.io, BASE=/repo
// The GitHub Actions workflow sets these automatically.
export default defineConfig({
  site: process.env.SITE || 'https://rp-reconnect.org',
  base: process.env.BASE || '/',
  trailingSlash: 'always',
  build: { format: 'directory' },
});
