# Deployment and maintenance (Render)

The site runs as two copies on [Render](https://render.com), both built from
this GitHub repository:

| Copy | Git branch | Render service | Address | `APP_ENV` |
| --- | --- | --- | --- | --- |
| **Production** (live) | `main` | `chosenfew-site` | your domain | `production` |
| **Development** | `develop` | `chosenfew-site-dev` | `chosenfew-site-dev.onrender.com` | `staging` |

The development copy shows a yellow "Development site" banner and tells
search engines not to list it. Both services are defined in `render.yaml`.

Each push to `main` or `develop` runs the **Tests** workflow on GitHub
(`.github/workflows/tests.yml`). Render deploys a branch only after its tests
pass (`autoDeployTrigger: checksPass`), so a broken change never goes live.

---

## 1. First-time setup

### 1.1 Create both services from the Blueprint

1. Sign in to Render and connect your GitHub account (allow access to
   `NiDaSanti/chosenfew-site`).
2. **New → Blueprint**, pick the repository, branch `main`. Render reads
   `render.yaml` and lists both services.
3. Render asks for each value marked `sync: false`:

   | Variable | Production | Development |
   | --- | --- | --- |
   | `SITE_URL` | `https://www.yourdomain.org` (the address visitors use) | not used |
   | `MAIL_API_KEY` | Resend API key | Resend API key (can be the same) |
   | `MAIL_FROM` | e.g. `prayer@yourdomain.org` (must be on a domain verified in Resend) | same |
   | `PRAYER_TO_EMAIL` | the prayer team's inbox | **a test inbox**, so test requests don't reach the team |

   If the email details aren't ready yet, you can leave them blank: the site
   still runs, and the prayer form tells visitors to email chosenfewoutreach@gmail.com instead. Add them
   later under the service's **Environment** tab, then redeploy.
4. Click **Apply**. The first deploy takes a few minutes. Check
   `https://chosenfew-site.onrender.com/healthz` shows `ok`.

**Prayer Space database:** the Blueprint also creates a Postgres database,
`chosenfew-db` (**Basic 256 MB**, paid), and connects it to production as
`DATABASE_URL`. It also creates a random `PRAYER_ADMIN_SECRET` on both
services. Nothing to type in. The development copy has no database: its
prayers are kept in memory and cleared on every deploy or restart.
If the services already exist, open the Blueprint in Render and click
**Sync** (or **Manual sync**) after this change reaches `main`, so the
database is created.

**Plans:** production is set to **Starter** (paid), which stays awake so the
site never takes 30+ seconds to wake up for a visitor. Development is
**Free**, which sleeps when nobody is using it. You can change either under
the service's **Settings → Instance type**.

### 1.2 Connect your domain to production

1. Open the **chosenfew-site** service → **Settings → Custom Domains → Add**.
   Add `yourdomain.org` and `www.yourdomain.org`. Render redirects one to
   the other automatically.
2. At your domain registrar, add the DNS records Render shows. Usually:

   | Type | Name | Value |
   | --- | --- | --- |
   | `CNAME` | `www` | `chosenfew-site.onrender.com` |
   | `A` (or `ALIAS`/`ANAME`) | `@` | the address Render shows for the root domain |

   Remove any old `A`/`AAAA` records for the same names (for example, from a
   previous website host).
3. Back in Render, click **Verify**. Render issues the HTTPS certificate
   automatically. DNS changes can take from minutes to a few hours.
4. Make sure `SITE_URL` matches the address you want people to use (with or
   without `www`), then redeploy.

### 1.3 Email (prayer requests)

1. In [Resend](https://resend.com), **Domains → Add domain** → your domain.
2. Add the DNS records Resend shows (SPF and DKIM) at your registrar, and
   wait for it to show **Verified**.
3. Create an API key (**API Keys → Create**, sending access only) and put it
   in `MAIL_API_KEY` on both services.
4. Send a test prayer request on the development site and check the test
   inbox.

### 1.4 Protect the `main` branch (recommended)

On GitHub: **Settings → Branches → Add branch ruleset** for `main`:
require a pull request before merging, and require the **Tests** check to
pass. This makes production changes go through `develop` first.

---

## 2. Everyday workflow

```
feature branch ──► develop ──► (check dev site) ──► main ──► live site
```

1. **Start from `develop`:**
   ```sh
   git switch develop && git pull
   git switch -c update-events-copy     # short name for the change
   ```
2. Make the change and run it locally (`npm run dev`, then
   http://localhost:3000). Run `npm test`.
3. Merge it into `develop` and push:
   ```sh
   git switch develop && git merge update-events-copy && git push
   ```
   Tests run, then the development site updates. Check it at
   `https://chosenfew-site-dev.onrender.com`.
4. **Release to the live site:** on GitHub, open a pull request from
   `develop` into `main`, review it, and merge. Tests run again, then
   production deploys.

Content-only changes (`data/*.json`, photos in `public/img/gallery/`) follow
the same path.

### Releasing a version

Versions follow `MAJOR.MINOR.PATCH` (1.0.0, 1.1.0, 1.1.1):

- **PATCH**: fixes and wording changes.
- **MINOR**: new pages or features.
- **MAJOR**: a redesign or a big change in how the site works.

When releasing:

1. On `develop`, update `"version"` in `package.json` and add a section to
   `CHANGELOG.md`. Commit and push.
2. Merge `develop` into `main` (pull request).
3. Tag the release on `main` and push the tag:
   ```sh
   git switch main && git pull
   git tag -a v1.1.0 -m "Version 1.1.0"
   git push origin v1.1.0
   ```

The development banner shows the current version number.

### Urgent fix on the live site (hotfix)

```sh
git switch main && git pull
git switch -c hotfix-contact-phone
# fix, npm test, commit
```
Open a pull request into `main`. After it's merged, bring the fix back into
`develop` so it isn't lost:
```sh
git switch develop && git pull && git merge main && git push
```

### Rolling back

In Render, open the service → **Events**, find the last good deploy and
click **Rollback**. Then fix the problem on `develop` as usual.

---

## 3. Settings reference

All settings are environment variables (Render: service → **Environment**;
locally: `.env`, see `.env.example`).

| Variable | Purpose |
| --- | --- |
| `NODE_ENV` | `production` on Render (HTTPS redirect, caching, quiet errors) |
| `APP_ENV` | `production` (live) or `staging` (development copy) |
| `SITE_URL` | Public address for canonical links and `sitemap.xml` |
| `MAIL_API_KEY`, `MAIL_FROM`, `PRAYER_TO_EMAIL` | Prayer request email via Resend |
| `DATABASE_URL` | Prayer Space database (filled in by the Blueprint from `chosenfew-db`) |
| `PRAYER_ADMIN_SECRET` | Signs the Approve / Hide links in prayer emails (generated by the Blueprint). Changing it makes links in older emails stop working |
| `EVENTS_SOURCE` (`google-api` in `render.yaml`), `GOOGLE_API_KEY`, `GOOGLE_CALENDAR_ID` | Events from Google Calendar, updated within a minute; enter the key and ID in the dashboard. See `docs/events-source.md`, Part 2 |
| `TRUST_PROXY_HOPS` | Proxies in front of the app (default `1`, right for Render) |

Health check: `GET /healthz` returns `ok`. Search engines: `GET /robots.txt`,
`GET /sitemap.xml` (live site only, needs `SITE_URL`).
