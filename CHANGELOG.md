# Changelog

All notable changes to the Chosen Few Outreach Ministries website.
Versions follow `MAJOR.MINOR.PATCH`; see `docs/deployment.md`.

## [1.0.0] - 2026-12-22

First public version.

### Pages
- Home with full-width photo hero, partners, ministries, photo mosaic,
  vision and giving call to action
- About, with leadership team
- Ministry pages: Prison Ministry, Halfway Houses, Kingdom Men Brotherhood,
  Community Impact Events
- Events & Outings with upcoming/past and type filters
- Gallery with full-screen photo viewer
- Give, Contact (prayer request form), Watch, Privacy, 404 and 500 pages

### Features
- Light and dark themes, following the visitor's system setting
- Events from `data/events.json` or Google Calendar (iCal), with
  recurring events, cancellations and a fallback cache
- Prayer requests emailed through Resend, with rate limiting and a
  spam honeypot; nothing is stored on the site
- Strict Content Security Policy, HTTPS redirect, security headers
- `robots.txt`, `sitemap.xml` and canonical links for the live site

### Operations
- Render Blueprint with production (`main`) and development (`develop`)
  services; deploys wait for GitHub tests to pass
- Development copy shows a banner and is hidden from search engines
- Settings through environment variables or a local `.env` file
