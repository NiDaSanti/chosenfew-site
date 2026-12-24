# Technical documentation

The website of Chosen Few Outreach Ministries (Long Beach, CA) is a small
server-rendered Node.js application. This document explains how it is built
and how to work on it. For specific tasks, see:

| Task | Guide |
| --- | --- |
| Hosting, domains, releases | [deployment.md](deployment.md) |
| Connecting Google Calendar | [events-source.md](events-source.md) |
| Adding gallery photos | [gallery.md](gallery.md) |
| Version history | [../CHANGELOG.md](../CHANGELOG.md) |

Current version: **1.0.0** (`package.json`).

---

## 1. Overview

| | |
| --- | --- |
| Runtime | Node.js 22 (`.node-version`, `engines: 22.x`) |
| Server | Express 5 |
| Templates | Nunjucks (`views/`), rendered on the server |
| Styling | Bootstrap 5.3.8 (vendored in `public/vendor/`) plus `public/css/app.css` |
| Browser JS | Three small files: `public/js/theme.js`, `public/js/app.js`, and `public/js/prayer-space.js` (Prayer Space page only). No framework and no build step. |
| Content | JSON files in `data/`. |
| Database | Postgres (Render), for Prayer Space prayers only; in memory when `DATABASE_URL` is unset |
| Email | [Resend](https://resend.com), for prayer requests only |
| Events | `data/events.json` or public Google Calendar iCal feeds |
| Hosting | Render, two services from `render.yaml` |
| CI | GitHub Actions, `.github/workflows/tests.yml` |

The site is **not static**. Every page is rendered by Express when it is
requested. The server is needed for the prayer form, the Google Calendar
events, the HTTPS redirect and security headers, and the per-environment
behaviour (banner, `noindex`, sitemap).

All pages work without JavaScript. Scripts only add enhancements: the theme
and animation switches, the gallery viewer and inline video players.

---

## 2. Getting started

```sh
npm ci
touch .env               # then add what you need (section 14); everything is optional locally
npm run dev              # http://localhost:3000, restarts on file changes
npm test                 # node:test + supertest
```

| Script | What it does |
| --- | --- |
| `npm start` | Start the server (used by Render) |
| `npm run dev` | Start with `node --watch` |
| `npm test` | Run every file in `test/` |
| `npm run events:check -- "<ics url>"` | Read a Google Calendar feed and list its upcoming events |

`lib/load-env.js` loads `.env` with Node's built-in `process.loadEnvFile`,
when the file exists. It skips this under `node --test`, so tests never read
local secrets. Variables set by the host always win over `.env`.

Python scripts (asset generation only, not needed to run the site) require
Python 3 and Pillow. See [section 9](#9-images-and-generated-assets).

---

## 3. Project layout

```
server.js               App setup: middleware, security, static files, routers, errors
lib/
  config.js             APP_ENV / SITE_URL helpers, start-up config warnings
  content.js            Loads data/*.json once, query helpers for pages
  events-source.js      Events from JSON or Google Calendar, with caching
  images.js             srcset()/sized() template helpers for responsive images
  mailer.js             Sends prayer-request email through Resend
  prayer-store.js       Prayer Space storage: Postgres (DATABASE_URL) or in memory
  prayer-space.js       Redaction and display names for public prayers
  same-origin.js        Cross-site request check shared by the form routes
  render.js             Full page vs. partial (HX-Request) rendering
  load-env.js           Loads .env locally
routes/
  pages.js              All page GET routes
  prayer.js             POST /prayer
  prayer-space.js       /prayer-space page, posting, "I prayed" count
  seo.js                /robots.txt, /sitemap.xml
  redirects.js          301s from old site URLs
  mailer.js             Unused leftover (see section 12)
views/
  layout.njk            Shared shell: <head>, meta and link cards, header, footer, icon sprite
  pages/*.njk           One template per page (+ 404, 500)
  partials/*.njk        Event list, video list/player, prayer result, social links
data/                   Site content (JSON)
public/                 Served as-is: css/, js/, img/, vendor/, site.webmanifest
scripts/                Calendar check, image optimiser, link-card generator
test/                   Automated tests (+ fixtures/calendar.ics)
docs/                   This and the other guides
render.yaml             Render Blueprint (production + development)
```

---

## 4. Request pipeline

Middleware order in `server.js`:

1. **`GET /healthz`** returns `ok` with `no-store`. It runs before everything
   else, so Render's health check is never redirected.
2. **HTTPS redirect** (production only): a `308` to `https://` when
   `req.secure` is false. `trust proxy` is set from `TRUST_PROXY_HOPS`
   (default `1`), so Render's proxy headers are believed.
3. **helmet**: security headers and the Content Security Policy (section 7).
4. **compression**: gzip/deflate responses.
5. **HTML cache header**: `public, max-age=60, stale-while-revalidate=300` for
   GET requests that accept HTML.
6. **Body parsers**: urlencoded and JSON, both limited to `10kb`.
7. **Locals** for every template: `appEnv`, `siteUrl`, `requestOrigin`,
   `appVersion`, `site`, `currentPath`, `ministries` and `hasVideos`. On
   non-production copies this also sets `X-Robots-Tag: noindex, nofollow`.
8. **Static files** from `public/` (cache rules in section 8).
9. **Routers**: `seo`, `pages`, `prayer`, `redirects`.
10. **404 handler**, then the **error handler** (logs the code, method and
    URL, and adds the stack trace outside production; renders `pages/500`).

### Start-up (`require.main === module`)

- `validateRuntimeConfig()` logs missing mail settings, a missing `SITE_URL`
  in production, or `EVENTS_SOURCE=google-calendar` without a feed URL. It
  never stops the server.
- `keepAliveTimeout` is 65 s and `headersTimeout` 66 s. Both are longer than
  Render's load balancer allows idle connections, which avoids sporadic
  502 errors.
- `getEvents()` is called once to warm the events cache.

`server.js` exports `app` without listening, so the tests can drive it with
supertest.

---

## 5. Routes

| Method | Path | Handler | Notes |
| --- | --- | --- | --- |
| GET | `/` | pages | Home |
| GET | `/about` | pages | Includes the leadership team (`data/leaders.json`) |
| GET | `/ministries/:slug` | pages | Any slug in `data/ministries.json`; unknown slugs fall through to 404 |
| GET | `/events` | pages | `?past=1`, `?type=giveaway\|community\|retreat`; partial for `HX-Request`. Cards built by `lib/event-view.js` (date tile, time line) |
| GET | `/events/:key.ics` | pages | One event as a calendar file ("Add to calendar"); 404 for unknown keys |
| GET | `/gallery` | pages | `?category=<slug>`, `?page=n` (36 per page) |
| GET | `/watch` | pages | `?series`, `?speaker`, `?page` (12 per page); nav link hidden until a published video exists |
| GET | `/videos/:id/player` | pages | Returns the YouTube iframe partial; the ID is validated and must be in `data/videos.json` |
| GET | `/give`, `/contact`, `/privacy` | pages | `/contact` reads `?sent=1` / `?error=<code>` to show form results |
| POST | `/prayer` | prayer | See section 6 |
| GET | `/prayer-space` | prayer-space | Prayers as stars + list (latest 300) + the posting form; `?shared=1` / `?error=<code>` |
| POST | `/prayer-space` | prayer-space | Post a public prayer, shown at once (5 per IP per 15 min) |
| POST | `/prayer-space/:id/prayed` | prayer-space | "I prayed for this" (+1, JSON; 30 per IP per 15 min; same-origin only) |
| GET | `/robots.txt`, `/sitemap.xml` | seo | See section 10 |
| GET | `/healthz` | server.js | Health check |
| GET | old URLs | redirects | `/calendar`, `/giving`, `/leadership`, `/privacy-policy`, `/terms-and-conditions`, and the retired ministries (`/empowerment`, `/reach`, `/community-outreach` and their `/ministries/…` forms) all redirect with a 301 |

Page titles follow `"<Page> | Chosen Few Outreach Ministries"` (`pageTitle()`
in `routes/pages.js`; the site name comes from `data/site.json`).

**`HX-Request` partials.** `lib/render.js` returns only the partial template
when a request carries `HX-Request: true`. The prayer route and the 404/500
handlers do the same. No page loads htmx today, so in practice browsers
always get full pages. The branching is kept, and tested, so htmx could be
added later without route changes.

---

## 6. Prayer requests

`routes/prayer.js` → `lib/mailer.js` → Resend.

1. **Rate limit**: 5 requests per IP per 15 minutes (`express-rate-limit`,
   using the client IP from `trust proxy`).
2. **Same-origin check**: rejected (403) when the browser's `Sec-Fetch-Site`
   header is anything but `same-origin`/`none`, or, in browsers without it,
   when the `Origin` header names another host or is `null`.
3. **Validation**: name, email and message are required. Lengths are capped
   (name 120, email 254, phone 30, message 2500) and the email format is
   checked. Line breaks are removed from single-line fields, so they can't
   be used to inject email headers.
4. **Honeypot**: if the hidden `website` field is filled in, the route
   reports success but sends nothing.
5. **Send**: plain-text email to `PRAYER_TO_EMAIL` from `MAIL_FROM`. Resend
   reports some failures in its response instead of throwing; both kinds
   are treated as failures (`MAILER_PROVIDER_ERROR`).
6. **Response**: a `303` redirect to `/contact?sent=1` or
   `/contact?error=validation|rate-limit|security|service`. HX requests get
   the `prayer-result` partial instead.

**Privacy rule:** private prayer requests are never stored or logged; they
only travel in the team email. Logs contain only an error code. Keep it that
way. (Public Prayer Space posts are a separate feature, below.)

If any mail variable is missing, `getMailerConfig()` throws
`MAILER_CONFIG_ERROR`. The visitor sees a "temporarily unavailable" message
and the server keeps running.

### 6a. Prayer Space (public, separate from prayer requests)

`/prayer-space` is a public wall of prayers, drawn as stars. It has nothing
to do with the private form above: nothing posted here is emailed, and
nothing from the private form is stored here.

- **Posting** (`POST /prayer-space`): prayer text (required, 1,000
  characters) and an optional name to show (40). Rate limit 5 per IP per 15
  minutes, same-origin check, honeypot. The prayer is saved and shown at
  once; the visitor is sent back to `/prayer-space?shared=1&new=<id>#prayer-sky`,
  where their new star appears with a short glow and opens. Errors come back as `?error=validation|rate-limit|security|service`.
- **Redaction** (`lib/prayer-space.js`): emails, links, web addresses,
  `@handles` and numbers with 7+ digits are replaced with `[removed]`. A post
  that is only contact details is refused. A name that looks like contact
  details is dropped (shown as "Anonymous").
- **What is stored** (`prayers` table, created on first use): `id` (UUID),
  `text`, `display_name` (nullable), `status` (`approved` = shown,
  `hidden` = taken down), `created_at`, `approved_at`, `prayed_count`.
- **Storage**: `DATABASE_URL` set → Postgres (`pg`); unset → in memory,
  cleared on restart (local, tests, the development copy).
- **Page**: served with `Cache-Control: no-cache` so new prayers show on the
  next load. The server renders the latest 300 prayers as a list (escaped by
  Nunjucks). `public/js/prayer-space.js` reads that list and draws each
  prayer as a star on a `<canvas>` (no library, no inline code): drag to
  turn, click a star or "Show me a prayer" to open it, "I prayed for this"
  posts to the count endpoint (remembered in `localStorage`). With
  animations off the sky only moves when dragged. Without JavaScript the
  list and the form still work.
- **Taking a prayer down**: in the Render dashboard open the database's
  **Shell** (or connect with `psql`) and run
  `UPDATE prayers SET status = 'hidden' WHERE text ILIKE '%some words%';`.

---

## 7. Security

Content Security Policy (helmet, `server.js`):

| Directive | Value |
| --- | --- |
| `default-src`, `script-src`, `style-src`, `connect-src`, `font-src`, `form-action`, `base-uri` | `'self'` |
| `img-src` | `'self'`, `https://i.ytimg.com` (video thumbnails) |
| `frame-src` | `https://www.youtube-nocookie.com` |
| `frame-ancestors` | `'self'` |
| `object-src` | `'none'` |
| also | `upgrade-insecure-requests`, `block-all-mixed-content` (production only, so local http testing works) |

Rules that follow from this:

- **No inline `<script>` or `style="…"` attributes, and no `data:` images.**
  Put code in `public/js/` and styles in `public/css/app.css`. The JSON-LD
  block in `layout.njk` is allowed, because browsers don't execute it.
  Setting styles from JavaScript (`el.style.setProperty`) is allowed.
- Adding any third-party script, font, image host or iframe (for example
  Pushpay, Google Maps or analytics) requires adding that host to the
  matching directive.
- Nunjucks `autoescape` is on. Do not use `| safe` on content that could
  come from outside the repo (for example calendar text).

Other measures: HTTPS redirect, helmet defaults (HSTS, `nosniff`,
and others), referrer policy `strict-origin-when-cross-origin` (helmet's
`no-referrer` made browsers send `Origin: null` on our own form posts), `x-powered-by` off, 10 kB body limit,
rate-limited form, and secrets only in environment variables (`.env` is
git-ignored).

---

## 8. Performance and caching

| Response | `Cache-Control` |
| --- | --- |
| HTML pages | `public, max-age=60, stale-while-revalidate=300` |
| Static file requested with `?v=…` | `public, max-age=31536000, immutable` |
| Other static files (photos, icons, manifest) | `public, max-age=604800` (7 days) |
| `/healthz` | `no-store` |

**Asset versioning.** `layout.njk` links CSS and JS with `?v=<number>`, for
example `app.css?v=20270302`. Browsers keep these for a year, so **bump the
number in `layout.njk` whenever you change `app.css`, `app.js` or
`theme.js`**. Otherwise returning visitors keep the old file. Bootstrap uses
its own version (`?v=5.3.8`).

**Events cache** (`lib/events-source.js`) uses stale-while-revalidate:

- A fresh copy (younger than `EVENTS_CACHE_TTL_MINUTES`, default 15) is
  returned immediately.
- An expired copy is also returned immediately, while one background
  refresh runs. Concurrent visitors share that single refresh.
- With no copy yet, the request waits for the download. This happens only
  if a visitor arrives before the warm-up at start-up finishes.
- If the calendar fails, the last good copy is kept and retried after a
  minute. With no good copy, `data/events.json` is used.

**Images**: responsive `srcset` copies (section 9), `loading="lazy"` below the
fold, and a preloaded, `fetchpriority="high"` hero on the home page.
Compression is on for all responses.

---

## 9. Images and generated assets

### Responsive copies (`scripts/optimize-images.py`)

For each photo referenced by the site, the script writes smaller WebP copies
next to the original (`name-320.webp`, `-640`, `-1024`, `-1600`). It only
makes copies up to 90% of the original width, at quality 78. It records them
in `data/image-variants.json`.

Templates use two globals from `lib/images.js`:

```njk
<img src="{{ sized(photo, 1024) }}" srcset="{{ srcset(photo) }}" sizes="(min-width: 992px) 50vw, 100vw" …>
```

- `srcset(src)` returns the list of copies, or `''` if none exist.
- `sized(src, minWidth)` returns the smallest copy at least `minWidth` wide,
  or the original.

A photo without copies still works: it just loads the original. Run
`python3 scripts/optimize-images.py` after adding or replacing photos.

### Link cards and icons (`scripts/make-share-cards.py`)

The script generates:

- `public/img/share/*.jpg`: 1200×630 preview images for Open Graph and
  Twitter. There is one for each main page and one per ministry
  (`ministry-<slug>.jpg`).
- `public/img/ui/icon-192.png` and `icon-512.png`, referenced by
  `public/site.webmanifest`.

It uses the macOS system font (`SFNS.ttf`), so run it on a Mac. **Re-run it
when a ministry is added or renamed, or its description or photo changes.**
A test fails if any page points to a card that doesn't exist.

### Where images live

| Folder | Contents |
| --- | --- |
| `public/img/` | Site photos and their copies; the logo is `cr=w_833,h_500.webp` |
| `public/img/leaders/` | Leadership portraits |
| `public/img/gallery/` | Gallery uploads ([gallery.md](gallery.md)) |
| `public/img/share/` | Generated link cards |
| `public/img/ui/` | Favicon, touch and manifest icons, small SVGs |

`public/img/` also holds some large original PNGs that the site doesn't use
(for example `carrie-pollard.png`). They are not tracked in git.

---

## 10. Environments and SEO

Both Render services run with `NODE_ENV=production`. `APP_ENV` tells them
apart:

| `APP_ENV` | Where | Behaviour |
| --- | --- | --- |
| `production` | Live site (`main`) | Indexable. Canonical links, plus `robots.txt` with sitemap, if `SITE_URL` is set |
| `staging` | Development copy (`develop`) | Yellow banner with the version number; `noindex` (meta tag + `X-Robots-Tag`); `robots.txt` disallows everything; no sitemap |
| `development` | Your computer (default when `NODE_ENV` isn't `production`) | Same as staging |

`SITE_URL` (origin only, for example `https://www.example.org`) is used for
canonical links, `og:url`, link-card image URLs and the sitemap. Without it,
link cards fall back to the request's own address, so previews still work on
the development copy.

**`/robots.txt`** (production): allows `/` (including `/prayer-space`),
disallows `/prayer` (the private form endpoint) and `/videos/`, and lists the sitemap when `SITE_URL` is set.

**`/sitemap.xml`** (production with `SITE_URL` only): the static pages, plus
`/watch` when published videos exist, plus every ministry.

**Metadata** (`layout.njk`): every page gets a title, description,
canonical link, full Open Graph and `twitter:summary_large_image` tags, a
theme colour, icons and the manifest. A page customises them by setting
variables at the top of its template:

```njk
{% set description = 'One or two sentences for search results and link previews.' %}
{% set shareImage = '/img/share/about.jpg' %}
{% set shareAlt = 'Description of the card image' %}
{% set crumbs = [{ name: 'About', path: '/about' }] %}   {# breadcrumb after Home #}
{% set noindex = true %}                                  {# 404/500: keep out of search #}
```

Live pages also get `robots: index, follow, max-image-preview:large` (large
photo previews in Google). Set `GOOGLE_SITE_VERIFICATION` to the code from
Google Search Console's "HTML tag" method to add its verification meta tag.

**Structured data** (`lib/seo.js`, one JSON-LD `@graph` per page):

- `NGO` on every page: name, logo, email, address (5200 Atlantic
  Avenue, Long Beach), `Nonprofit501c3`, communities served, and social
  profiles from `data/site.json` once they're filled in.
- `WebSite` on the home page.
- `BreadcrumbList` on pages that set `crumbs`.
- `Event` for each upcoming event on `/events` that has a date, title and
  location (Google needs all three).

Only facts the site already states go in it. `<` is escaped so calendar or
data text can't break out of the script tag.

---

## 11. Content and data

All content lives in `data/*.json`. `lib/content.js` reads the files **once,
on first use, and keeps them in memory**. After editing a data file, restart
the server; a deploy does this automatically. Invalid JSON stops the page
from rendering, with an error naming the file.

| File | Shape | Used by |
| --- | --- | --- |
| `site.json` | `siteName`, `giving.pushpayUrl`, `giving.pushpayEmbedUrl`, `social.{facebook,instagram,youtube}`, `impact[]` | Titles, Give, Contact, footer, home impact strip (hidden while empty) |
| `ministries.json` | `[{ slug, name, icon, description, image, imageAlt, programs[], photos[] }]` | Navigation, home, ministry pages, sitemap, link cards. `photos` lists gallery `src` values shown in the ministry page's "In pictures" strip |
| `leaders.json` | `[{ name, title, image, bio, titleConfirmed }]` | About page |
| `events.json` | Events, when `EVENTS_SOURCE=json` (currently empty) | Events page, Google Calendar fallback |
| `gallery.json` | `[{ src, alt, caption, category, width, height }]` | Gallery, viewer, and photo strips on ministry pages and Give (`getGalleryPhotos`, `partials/photo-strip.njk`; Give's list is `GIVE_PHOTOS` in `routes/pages.js`) |
| `videos.json` | `[{ id, title, series, speaker, date }]` | Watch. Titles like `[… Placeholder]` are treated as drafts and hidden |
| `image-variants.json` | Generated, do not edit | `lib/images.js` |
| `schedule.json`, `partners.json` | Loaded but currently unused | — |

**Content rule:** only publish facts the ministry has confirmed. Leave
fields empty (for example `impact`, giving links, social links) until real
values are provided; the templates hide empty sections.

**Events** have three sources, chosen by `EVENTS_SOURCE`:

- `json`, the default.
- `google-calendar`: one general feed and/or one feed per type
  (`GOOGLE_CALENDAR_ICS_URL[_GIVEAWAY|_COMMUNITY|_RETREAT]`). Google can lag
  minutes to hours publishing changes to these addresses.
- `google-api`: the same calendars through the Google Calendar API
  (`GOOGLE_API_KEY` + `GOOGLE_CALENDAR_ID[_GIVEAWAY|_COMMUNITY|_RETREAT]`),
  re-read on a server timer every `EVENTS_API_REFRESH_SECONDS` (60). The
  Events page then carries `data-live-refresh`, and `app.js` re-fetches the
  list (`HX-Request: true`, list partial only) at that interval and on tab
  focus. `/events` is served `no-cache` with `Vary: HX-Request`.

Recurring events are expanded within `EVENTS_LOOKBACK_DAYS` and
`EVENTS_LOOKAHEAD_DAYS`. An event's type comes from its calendar or from a
`Type:` line in its description, and its first link becomes the
"Event details" button. Full setup: [events-source.md](events-source.md).

---

## 12. Front end

**Layout** (`views/layout.njk`): head metadata, skip link, the staging
banner, a sticky header with navigation (ministries dropdown built from
data) and the theme toggle, the page `content` block, and the footer.
Icons are an inline SVG sprite, used with `<svg><use href="#i-name">`.

**CSS** (`public/css/app.css`): written against design tokens (`--cf-*`
custom properties), with light and dark values chosen by
`[data-bs-theme]`. Bootstrap variables are mapped onto the same tokens. Fonts
use the system stack only; no web fonts are loaded.

**`theme.js`** runs in `<head>` before first paint and sets two attributes
on `<html>`:

- `data-bs-theme="light|dark"`: the saved choice (`localStorage.cf-theme`),
  or the device's colour scheme.
- `data-motion="full|reduce"`: the saved choice (`localStorage.cf-motion`),
  or the device's `prefers-reduced-motion` setting.

**`app.js`** (deferred):

- **Theme toggle**: saves the choice and follows device changes until the
  visitor picks a theme.
- **Animations switch** (footer, `role="switch"`): saves the choice and
  follows device changes until the visitor picks.
- **Scroll reveal**: an `IntersectionObserver` fades sections and cards in.
  Content is hidden only while `<html>` has both `data-motion="full"` and
  `cf-reveal-ready`, a class the script adds after it starts. If the script
  fails, nothing stays hidden.
- **Gallery viewer**: a Bootstrap modal and carousel that opens on the
  clicked photo.
- **Video thumbnails**: swapped for the YouTube player, or the link opens
  YouTube if that fails.

**Motion**: all animations and hover transitions are gated on
`[data-motion="full"]`. With `data-motion="reduce"`, Bootstrap's own
transitions are also cut to ~0 ms. Without JavaScript there is no
`data-motion` attribute, so nothing animates.

**Accessibility conventions**:

- Exactly one `<h1>` per page.
- Real links and buttons, never click handlers on divs.
- Labelled form fields.
- Visible focus states.
- `alt` text on every content image (`alt=""` for decorative ones).
- Colour contrast checked in both themes.

---

## 13. Testing and CI

`npm test` runs Node's built-in test runner on `test/*.test.js`. It uses no
network and no `.env`.

| File | Covers |
| --- | --- |
| `smoke.test.js` | Every page renders, HX partials, redirects, 404s, ministry pages, event filters, theme script order, gallery |
| `deploy.test.js` | `APP_ENV`/`SITE_URL` handling, start-up without mail config, robots/sitemap/canonical per environment, staging banner, image copies, cache headers, link cards on every page, manifest, animation switch |
| `events-source.test.js` | iCal parsing (recurrence, exclusions, cancellations, all-day, time zones), type and link extraction, HTTP fetch with fallback, stale-while-revalidate |
| `mailer.test.js` | Successful send, and Resend errors returned or thrown |

GitHub Actions runs `npm ci` and `npm test` on every push and pull request
to `main` and `develop`. Render deploys a branch only after that check
passes (`autoDeployTrigger: checksPass`).

---

## 14. Deployment summary

Full steps: [deployment.md](deployment.md).

| | Production | Development |
| --- | --- | --- |
| Branch | `main` | `develop` |
| Render service | `chosenfew-site` (Starter, always on) | `chosenfew-site-dev` (Free, sleeps) |
| `APP_ENV` | `production` | `staging` |
| Build / start | `npm ci --omit=dev` / `npm start` | same |
| Health check | `/healthz` | same |

Environment variables (put them in `.env` locally, or in the Render dashboard):

| Variable | Required | Purpose |
| --- | --- | --- |
| `APP_ENV` | Set by Blueprint | Which copy this is |
| `SITE_URL` | Production | Canonical address |
| `MAIL_API_KEY`, `MAIL_FROM`, `PRAYER_TO_EMAIL` | For the prayer form | Resend credentials, sender, recipient |
| `DATABASE_URL` | Production (Blueprint) | Postgres for public Prayer Space prayers; in memory when unset |
| `EVENTS_SOURCE` | No (`json`) | `json`, `google-calendar` or `google-api` |
| `GOOGLE_CALENDAR_ICS_URL…` | With `google-calendar` | iCal feed(s) |
| `GOOGLE_API_KEY`, `GOOGLE_CALENDAR_ID…` | With `google-api` | Calendar API key (restricted to the Calendar API) and calendar ID(s) |
| `EVENTS_API_REFRESH_SECONDS` | No (60) | How often `google-api` re-reads Google (min 15) |
| `EVENTS_TIMEZONE`, `EVENTS_CACHE_TTL_MINUTES`, `EVENTS_LOOKAHEAD_DAYS`, `EVENTS_LOOKBACK_DAYS`, `EVENTS_FETCH_TIMEOUT_MS` | No | Event tuning (defaults: `America/Los_Angeles`, 15, 365, 30, 8000) |
| `NODE_ENV`, `TRUST_PROXY_HOPS`, `PORT` | Set by host | Runtime |

---

## 15. Known issues and clean-up

These were found while writing this document. None of them affects the live
behaviour today.

1. **Pushpay embed would be blocked by the CSP.** `give.njk` shows an iframe
   when `site.giving.pushpayEmbedUrl` is set, but `frame-src` only allows
   YouTube. Before filling in that value, add the Pushpay host to
   `frameSrc` in `server.js`. The plain `pushpayUrl` link is unaffected.
2. **`routes/mailer.js` is dead code.** It is an earlier draft that nothing
   requires, and it would throw if it were required. The real mailer is
   `lib/mailer.js`. It is safe to delete.
3. **`htmx.org` is a dependency but is never loaded** in the browser. Either
   remove it from `package.json`, or vendor it and add `hx-*` attributes to
   use the existing partial rendering.
4. **Outdated header comments** in `routes/pages.js` and
   `routes/redirects.js` describe an earlier plan (old ministry slugs and
   redirect targets). The code itself is correct; the comments should be
   trimmed.
5. **`data/schedule.json` and `data/partners.json`** are loaded but not
   used. The partner names on the home page are written in `home.njk`.
6. **Content is loaded once per process.** Data edits need a restart, by
   design.

---

## 16. Common tasks

| I want to… | Do this |
| --- | --- |
| Edit page text | The page's template in `views/pages/` |
| Add a ministry | Add an entry to `data/ministries.json` with a photo, run `optimize-images.py` and `make-share-cards.py`, then restart. The nav, home page, footer, sitemap and route update automatically |
| Add a leader | Add the portrait to `public/img/leaders/` and an entry to `data/leaders.json`, then run `optimize-images.py` |
| Add gallery photos | [gallery.md](gallery.md) |
| Add an event | Add it to `data/events.json`, or to Google Calendar if connected |
| Turn on online giving | Set `site.giving.pushpayUrl` in `data/site.json` (see issue 1 before using the embed) |
| Add social links | Fill in `site.social` in `data/site.json` |
| Change styles or scripts | Edit `public/css/app.css` or `public/js/*.js`, then **bump `?v=` in `layout.njk`** |
| Add a new page | Add a route in `routes/pages.js` and a template that extends `layout.njk` with one `<h1>` and `description`/`shareImage`/`shareAlt`. Add the path to the sitemap in `routes/seo.js` and a card in `make-share-cards.py`, plus a smoke test |
| Allow a new external service | Add its host to the CSP in `server.js` |
| Release | Merge `develop` into `main`, update `version` and `CHANGELOG.md`, tag. Steps in [deployment.md](deployment.md) |
