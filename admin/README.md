# Site admin

A small password-protected admin for editing the website's text and images. It runs as a Cloudflare Worker (the free plan is plenty) because GitHub Pages can only serve static files.

## How it works

- All page copy and image choices live in `src/content/*.json` in this repo. The pages read from those files.
- When someone clicks **Save & publish**, the admin commits the changed JSON file (and any new images) to the `main` branch on GitHub. That push runs the existing Pages workflow, and the live site updates in about two minutes. Every change is also an ordinary Git commit you can review or revert.
- Uploaded photos are resized in the browser to a 2400px web version and an 800px thumbnail. Re-encoding them also strips camera metadata such as GPS location. They're saved under `public/images/uploads/`.
- Formatting in text fields: `**bold**`, `*italic*`, `[link text](https://example.org)`. Nothing else is turned into HTML.

## Who can do what

| | Owner (`SUPERUSER_EMAIL`) | Admin |
| --- | --- | --- |
| Edit text and images on every page | ✓ | ✓ |
| See the activity log and revert changes | ✓ | ✓ |
| See IP addresses and browsers in the log | ✓ | — |
| Add, turn off, delete admins; make sign-in links | ✓ | — |

The activity log records sign-ins (including failed ones), sign-outs, password changes, account changes, and every page edit and revert. For edits it shows the before and after text, any new images, and a link to the commit. Filter it by page, person or type; each page's editor also has a **History** button.

## Reverting a change

Every page edit in the log has a **Revert this change** button. It shows exactly what will change before anything is saved, then publishes like a normal save.

- It undoes only that one edit. If someone has edited the same field again since, that field is left as it is and listed as skipped, so a revert never wipes out later work.
- A revert is itself a new entry in the log, so it can be reverted too. The original entry is marked **Reverted**.
- Uploaded images stay in the repo after a revert; only the page goes back to the earlier image.

There is no email sending. When the owner adds an admin, the admin shows a one-time link that the owner sends to that person. The person uses it to choose a password; the link expires after 7 days. Password resets work the same way (link valid 24 hours).

## Security notes

- Passwords: at least 12 characters, stored as PBKDF2-SHA256 hashes (100,000 iterations).
- Sessions: an HttpOnly, `SameSite=Strict`, `__Host-` cookie that lasts 12 hours, with session tokens stored only as hashes. Changing a password signs out the account's other sessions. Turning an account off signs it out everywhere.
- After 5 failed sign-ins for one email (or 20 from one IP address) in 15 minutes, sign-in is paused for that email or address.
- Every write needs a custom request header, and no CORS is offered, so other sites can't trigger actions. A strict Content-Security-Policy is set on the admin pages.
- Edits are checked on the server: a page's fields can't be added or removed, image names must be real file names, and uploads must actually be JPEG/PNG/WebP/GIF. If two people edit the same page at once, the second save is refused instead of overwriting the first.
- The GitHub token only lives in Cloudflare as a secret. Give it access to this one repository and nothing else.

## One-time setup

You need a Cloudflare account and the GitHub repo. Run everything from this `admin/` folder.

1. **Install and sign in to Cloudflare**

   ```bash
   npm install
   npx wrangler login
   ```

2. **Create the database.** Copy the `database_id` it prints into `wrangler.jsonc`, then create the tables:

   ```bash
   npx wrangler d1 create rp-admin
   npm run db:migrate
   ```

3. **Create a GitHub token** at https://github.com/settings/personal-access-tokens/new (fine-grained):
   - Repository access: *Only select repositories* → `rp-reconnect`
   - Permissions: **Contents: Read and write**, **Actions: Read-only**
   - Then store it in Cloudflare (paste when asked):

   ```bash
   npx wrangler secret put GITHUB_TOKEN
   ```

4. **Check `wrangler.jsonc`**: `SITE_URL` (the live site, used for image previews), `SUPERUSER_EMAIL`, `GITHUB_REPO`. When the site moves to rp-reconnect.org, change `SITE_URL` and deploy again.

5. **Deploy.** It prints the admin's address, e.g. `https://rp-admin.<your-subdomain>.workers.dev`.

   ```bash
   npm run deploy
   ```

6. **Create the owner login.** This prints a one-time link (valid 24 hours) to set the owner's password:

   ```bash
   npm run superuser-link -- --url https://rp-admin.<your-subdomain>.workers.dev
   ```

   Only someone signed in to the Cloudflare account can run this, so it also works as the owner's password recovery.

7. *(Optional)* Put the admin's address in `adminUrl` in `../src/config.ts` so `/admin/` on the website forwards there.

## Trying it locally

Local mode keeps edits in a local database instead of committing to GitHub. Run the site and the admin side by side:

```bash
cp .dev.vars.example .dev.vars
npm run db:migrate:local
npm run seed:local
npm run dev                          # admin at http://localhost:8787
npm run superuser-link -- --local    # owner sign-in link
```

Run `npm run dev` in the repo root as well, so image previews load from http://localhost:4321.
