#!/usr/bin/env node
// Creates (or recovers) the owner account and prints a one-time link to set
// its password. Only someone signed in to the Cloudflare account can run it.
//
//   npm run superuser-link -- --url https://rp-admin.<you>.workers.dev
//   npm run superuser-link -- --local          (local development)
import { createHash, randomBytes } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const args = process.argv.slice(2);
const local = args.includes('--local');
const urlArg = args[args.indexOf('--url') + 1];
const base = local ? 'http://localhost:8787' : args.includes('--url') ? urlArg : null;
if (!base) {
  console.error('Pass --url <your admin address> (or --local).');
  process.exit(1);
}

const config = readFileSync(new URL('../wrangler.jsonc', import.meta.url), 'utf8');
const email = config.match(/"SUPERUSER_EMAIL":\s*"([^"]+)"/)?.[1]?.toLowerCase();
if (!email || !/^[^\s@']+@[^\s@']+$/.test(email)) {
  console.error('Set a valid SUPERUSER_EMAIL in wrangler.jsonc first.');
  process.exit(1);
}

const token = randomBytes(32).toString('base64url');
const hash = createHash('sha256').update(token).digest('hex');
const expires = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();

const sql = `
INSERT INTO users (email, role, status) VALUES ('${email}', 'superuser', 'invited')
  ON CONFLICT(email) DO UPDATE SET role = 'superuser', status = CASE WHEN password_hash IS NULL THEN 'invited' ELSE 'active' END;
DELETE FROM tokens WHERE user_id = (SELECT id FROM users WHERE email = '${email}') AND used_at IS NULL;
INSERT INTO tokens (token_hash, user_id, purpose, expires_at)
  SELECT '${hash}', id, CASE WHEN password_hash IS NULL THEN 'invite' ELSE 'reset' END, '${expires}' FROM users WHERE email = '${email}';
INSERT INTO activity (user_email, action, target) VALUES ('${email}', 'owner_link_created', 'command line');
`;
execFileSync('npx', ['wrangler', 'd1', 'execute', 'rp-admin', local ? '--local' : '--remote', '--command', sql], {
  stdio: ['ignore', 'ignore', 'inherit'],
});

console.log(`\nOwner account: ${email}`);
console.log('Open this link within 24 hours to set the password (it works once):\n');
console.log(`  ${base.replace(/\/$/, '')}/#/set-password?token=${token}\n`);
