# Chosen Few Outreach Ministries website

Website for Chosen Few Outreach Ministries, Long Beach, CA.
Node.js 22, Express 5, Nunjucks templates and Bootstrap 5.3.

## Run it locally

```sh
npm install
touch .env                # optional: settings, see docs/technical.md section 14
npm run dev               # http://localhost:3000, restarts on code changes
npm test
```

Changes to `data/*.json` need a server restart.

## Branches and deployment

| Branch | Deploys to |
| --- | --- |
| `main` | the live site (Render service `chosenfew-site`) |
| `develop` | the development site (Render service `chosenfew-site-dev`) |

Work on `develop` (or a branch off it), check the development site, then merge
`develop` into `main` with a pull request to go live. Full steps, domain and
email setup: [docs/deployment.md](docs/deployment.md).

## Where things live

| Path | What |
| --- | --- |
| `views/` | Page templates (`layout.njk` is the shared header and footer) |
| `public/css/app.css` | Site styles, light and dark themes |
| `data/` | Editable content: ministries, leaders, gallery, events, videos, site settings |
| `routes/` | Page, prayer form, redirect and SEO routes |
| `lib/` | Content loading, events (JSON or Google Calendar), email, settings |
| `test/` | Automated tests (`npm test`) |

## Guides

- [Technical documentation](docs/technical.md)
- [Deployment and maintenance](docs/deployment.md)
- [Events and Google Calendar](docs/events-source.md)
- [Adding gallery photos](docs/gallery.md)
- [Changelog](CHANGELOG.md)
