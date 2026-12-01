#!/usr/bin/env node
// Copies the site's editable content into the local admin database so the
// admin can be tried without GitHub (CONTENT_STORE=local). Images are listed
// by name only and previewed from the local site at SITE_URL.
import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

const root = new URL('../../', import.meta.url).pathname;
const rows = [];
for (const f of readdirSync(join(root, 'src/content'))) {
  if (f.endsWith('.json')) rows.push([`src/content/${f}`, readFileSync(join(root, 'src/content', f)).toString('base64')]);
}
for (const f of readdirSync(join(root, 'public/images'), { withFileTypes: true })) {
  if (f.isFile()) rows.push([`public/images/${f.name}`, null]);
}
const q = (v) => (v === null ? 'NULL' : `'${v.replace(/'/g, "''")}'`);
const sql =
  'DELETE FROM local_files;\n' +
  rows.map(([p, c]) => `INSERT INTO local_files (path, content) VALUES (${q(p)}, ${q(c)});`).join('\n');
const file = join(mkdtempSync(join(tmpdir(), 'rp-seed-')), 'seed.sql');
writeFileSync(file, sql);
execFileSync('npx', ['wrangler', 'd1', 'execute', 'rp-admin', '--local', '--file', file], { stdio: 'inherit' });
console.log(`Seeded ${rows.length} files.`);
