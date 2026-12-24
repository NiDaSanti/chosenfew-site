const test = require('node:test');
const assert = require('node:assert/strict');
const request = require('supertest');
const { getAppEnv, getSiteUrl, validateRuntimeConfig } = require('../lib/config');
const app = require('../server');

const KEYS = ['APP_ENV', 'SITE_URL', 'NODE_ENV'];

function withEnv(values, fn) {
  return async (t) => {
    const saved = Object.fromEntries(KEYS.map((key) => [key, process.env[key]]));
    for (const key of KEYS) delete process.env[key];
    Object.assign(process.env, values);
    try {
      await fn(t);
    } finally {
      for (const key of KEYS) {
        if (saved[key] === undefined) delete process.env[key];
        else process.env[key] = saved[key];
      }
    }
  };
}

test('getAppEnv reads APP_ENV and falls back to NODE_ENV', () => {
  assert.equal(getAppEnv({ APP_ENV: 'staging', NODE_ENV: 'production' }), 'staging');
  assert.equal(getAppEnv({ APP_ENV: ' Production ' }), 'production');
  assert.equal(getAppEnv({ NODE_ENV: 'production' }), 'production');
  assert.equal(getAppEnv({ APP_ENV: 'nonsense' }), 'development');
  assert.equal(getAppEnv({}), 'development');
});

test('getSiteUrl keeps only a clean origin', () => {
  assert.equal(getSiteUrl({ SITE_URL: 'https://www.example.org/' }), 'https://www.example.org');
  assert.equal(getSiteUrl({ SITE_URL: 'https://www.example.org/about?x=1' }), 'https://www.example.org');
  assert.equal(getSiteUrl({ SITE_URL: 'javascript:alert(1)' }), '');
  assert.equal(getSiteUrl({ SITE_URL: 'not a url' }), '');
  assert.equal(getSiteUrl({}), '');
});

test('production starts without mail settings and reports them', (t) => {
  const error = t.mock.method(console, 'error', () => {});
  t.mock.method(console, 'warn', () => {});
  const result = validateRuntimeConfig({ NODE_ENV: 'production', APP_ENV: 'production' });
  assert.deepEqual(result.missingProductionVars, ['MAIL_API_KEY', 'MAIL_FROM', 'PRAYER_TO_EMAIL']);
  assert.equal(error.mock.callCount(), 1);
});

test('live site: indexable, canonical links, robots and sitemap', withEnv({ APP_ENV: 'production', SITE_URL: 'https://www.example.org' }, async () => {
  const page = await request(app).get('/about').expect(200);
  assert.equal(page.headers['x-robots-tag'], undefined);
  assert.match(page.text, /<link rel="canonical" href="https:\/\/www\.example\.org\/about" \/>/);
  assert.doesNotMatch(page.text, /noindex/);
  assert.match(page.text, /<meta name="robots" content="index, follow, max-image-preview:large" \/>/);
  assert.doesNotMatch(page.text, /cf-env-banner/);

  const robots = await request(app).get('/robots.txt').expect(200);
  assert.match(robots.text, /Allow: \//);
  assert.match(robots.text, /Sitemap: https:\/\/www\.example\.org\/sitemap\.xml/);

  const sitemap = await request(app).get('/sitemap.xml').expect(200);
  assert.match(sitemap.headers['content-type'], /xml/);
  assert.match(sitemap.text, /<loc>https:\/\/www\.example\.org\/<\/loc>/);
  assert.match(sitemap.text, /<loc>https:\/\/www\.example\.org\/ministries\/prison<\/loc>/);
  assert.match(sitemap.text, /<loc>https:\/\/www\.example\.org\/prayer-space<\/loc>/);
  assert.doesNotMatch(sitemap.text, /\/prayer</);
  // The private form endpoint stays out of search; the Prayer Space doesn't.
  assert.match(robots.text, /Disallow: \/prayer\$\n/);

  // Once a prayer is posted, the Prayer Space entry carries its date.
  const { getPrayerStore } = require('../lib/prayer-store');
  await getPrayerStore().add({ text: 'Please pray for my family.', displayName: '' });
  const fresh = await request(app).get('/sitemap.xml').expect(200);
  assert.match(fresh.text, /<loc>https:\/\/www\.example\.org\/prayer-space<\/loc><lastmod>\d{4}-\d{2}-\d{2}T[\d:.]+Z<\/lastmod>/);

  // The Prayer Space page itself: search-friendly title, its own link-card image, the verse.
  const space = await request(app).get('/prayer-space').expect(200);
  assert.match(space.text, /<title>Prayer Space: Free Online Prayer Wall \|/);
  assert.match(space.text, /og:image" content="https:\/\/www\.example\.org\/img\/share\/prayer-space\.jpg"/);
  assert.match(space.text, /Romans 10:13/);
}));

test('development copy: banner, noindex and no sitemap', withEnv({ APP_ENV: 'staging', NODE_ENV: 'test' }, async () => {
  const page = await request(app).get('/').expect(200);
  assert.equal(page.headers['x-robots-tag'], 'noindex, nofollow');
  assert.match(page.text, /name="robots" content="noindex, nofollow"/);
  assert.match(page.text, /Development site · v\d+\.\d+\.\d+/);

  const robots = await request(app).get('/robots.txt').expect(200);
  assert.equal(robots.text, 'User-agent: *\nDisallow: /\n');

  await request(app).get('/sitemap.xml').expect(404);
}));

test('photos offer smaller copies and versioned files are cached for a year', async () => {
  const { srcset, sized } = require('../lib/images');
  const hero = '/img/Messenger_creation_AD00FF75-0F73-46BA-A970-A3.webp';
  assert.match(srcset(hero), /-320\.webp 320w, .*-640\.webp 640w, .* 1542w$/);
  assert.equal(sized(hero, 600), '/img/Messenger_creation_AD00FF75-0F73-46BA-A970-A3-640.webp');
  assert.equal(srcset('/img/not-processed.webp'), '');
  assert.equal(sized('/img/not-processed.webp', 640), '/img/not-processed.webp');

  const home = await request(app).get('/').expect(200);
  assert.match(home.text, /<link rel="preload" as="image"[^>]+imagesrcset="[^"]+320w/);
  assert.match(home.text, /class="cf-hero-bg" src="[^"]+-1024\.webp" srcset="[^"]+" sizes="\(max-width: 767px\) 66vw, 100vw"/);

  const css = await request(app).get('/css/app.css?v=1').expect(200);
  assert.equal(css.headers['cache-control'], 'public, max-age=31536000, immutable');
  const photo = await request(app).get('/img/ui/favicon.png').expect(200);
  assert.equal(photo.headers['cache-control'], 'public, max-age=604800');
});

test('every page has a link preview card whose image exists', withEnv({ APP_ENV: 'production', SITE_URL: 'https://www.example.org' }, async () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const { getMinistries } = require('../lib/content');
  const pages = ['/', '/about', '/events', '/gallery', '/give', '/contact', '/privacy']
    .concat(getMinistries().map((m) => `/ministries/${m.slug}`));

  for (const page of pages) {
    const res = await request(app).get(page).expect(200);
    const meta = (key) => {
      const match = res.text.match(new RegExp(`<meta (?:property|name)="${key}" content="([^"]*)"`));
      return match ? match[1] : null;
    };
    const image = meta('og:image');
    assert.ok(image && image.startsWith('https://www.example.org/img/share/'), `${page} og:image ${image}`);
    const file = path.join(__dirname, '..', 'public', new URL(image).pathname);
    assert.ok(fs.existsSync(file), `${page} card file missing: ${file}`);
    assert.equal(meta('twitter:image'), image);
    assert.equal(meta('twitter:card'), 'summary_large_image');
    assert.ok(meta('og:description').length > 40, `${page} description`);
    assert.equal(meta('og:url'), `https://www.example.org${page}`);
    assert.ok(meta('og:image:alt'), `${page} image alt`);
  }

  const ministry = await request(app).get('/ministries/housing');
  assert.match(ministry.text, /og:image" content="https:\/\/www\.example\.org\/img\/share\/ministry-housing\.jpg"/);
}));

test('link cards fall back to the request address without SITE_URL, and the manifest is served', withEnv({ APP_ENV: 'staging' }, async () => {
  const res = await request(app).get('/about').set('Host', 'chosenfew-site-dev.onrender.com').expect(200);
  assert.match(res.text, /og:image" content="http:\/\/chosenfew-site-dev\.onrender\.com\/img\/share\/about\.jpg"/);

  const manifest = await request(app).get('/site.webmanifest').expect(200);
  assert.match(manifest.headers['content-type'], /manifest\+json|json/);
  const fs = require('node:fs');
  const path = require('node:path');
  for (const icon of JSON.parse(manifest.text).icons) {
    assert.ok(fs.existsSync(path.join(__dirname, '..', 'public', icon.src)), icon.src);
  }
}));

test('animations follow the device setting and every page has the on/off switch', async () => {
  const theme = await request(app).get('/js/theme.js').expect(200);
  assert.match(theme.text, /prefers-reduced-motion: reduce/);
  assert.match(theme.text, /data-motion/);

  for (const url of ['/', '/about', '/contact']) {
    const res = await request(app).get(url).expect(200);
    assert.match(res.text, /role="switch" data-motion-toggle aria-checked="true"/, url);
  }

  // Content may only start hidden while the script that reveals it is running.
  const css = await request(app).get('/css/app.css').expect(200);
  assert.match(css.text, /\[data-motion="full"\]\.cf-reveal-ready \.cf-reveal-target:not\(\.is-visible\)/);
});
