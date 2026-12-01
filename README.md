# Renascence Project website

Static rebuild of [rp-reconnect.org](https://rp-reconnect.org) using [Astro](https://astro.build), hosted for free on GitHub Pages. Every page from the WordPress site lives at the same URL.

## Run locally

```bash
npm install
npm run dev      # http://localhost:4321
npm run build    # outputs to dist/
```

## Where things live

| What | File |
| --- | --- |
| **Page text and image choices** (edited from the admin) | `src/content/*.json` |
| Pages (one file per URL) | `src/pages/` |
| Site header, footer, mailing list band | `src/components/` |
| Menu links | `src/data/nav.ts` |
| Partners (carousel + directory) | `src/content/partners.json` |
| **Events** (page + `/events.ics` calendar feed) | `src/content/events.json` |
| **Form endpoints** | `src/config.ts` |
| Colors, fonts, spacing | `src/styles/global.css` (`:root` tokens) |
| Images / video | `public/images/`, `public/media/` (`public/images/thumbs/` = 800px versions) |

## Site admin

Logged-in admins can change page text and images at `/admin/` without touching code. Each save becomes a commit here, and the site redeploys automatically. Setup, roles and the activity log are described in [admin/README.md](admin/README.md).

Text fields accept `**bold**`, `*italic*` and `[link text](https://…)`.

## Forms

GitHub Pages can't run server code, so the Contact, Volunteer, Newsletter and "Have a Question?" forms post to a hosted form service. Free option:

1. Create a form at [formspree.io](https://formspree.io) for each form (or one shared form).
2. Paste each endpoint (`https://formspree.io/f/xxxxxxx`) into `src/config.ts`.

Until an endpoint is filled in, that form shows a "not connected yet" message instead of silently failing.

## Deploying to GitHub Pages

1. Create a GitHub repo and push this folder to its `main` branch.
2. In the repo: **Settings → Pages → Build and deployment → Source: GitHub Actions**.
3. The workflow in `.github/workflows/deploy.yml` builds and publishes on every push to `main`.

The site is live at https://megulo25.github.io/rp-reconnect/ until a custom domain is set. The workflow builds for whichever address Pages reports, so no code changes are needed when you switch.

### Pointing rp-reconnect.org at GitHub

When you're ready to switch over:

1. In **Settings → Pages → Custom domain**, enter `rp-reconnect.org` and save, then re-run the deploy workflow (or push any commit).
2. At your DNS provider (GoDaddy DNS can stay even if hosting moves), set:
   - `A` records for `@` → `185.199.108.153`, `185.199.109.153`, `185.199.110.153`, `185.199.111.153`
   - `CNAME` record for `www` → `<your-github-username>.github.io`
3. Once DNS resolves, tick **Enforce HTTPS**.
