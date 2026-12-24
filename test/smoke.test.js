const test = require('node:test');
const assert = require('node:assert/strict');
const request = require('supertest');

const app = require('../server');

test('GET /healthz returns 200 and ok', async () => {
  const res = await request(app).get('/healthz');

  assert.equal(res.status, 200);
  assert.equal(res.text, 'ok');
});

test('GET /watch returns 200 with page heading', async () => {
  const res = await request(app).get('/watch');

  assert.equal(res.status, 200);
  assert.match(res.text, /<h1[^>]*>[\s\S]*Watch[\s\S]*<\/h1>/i);
});

test('GET /watch with HX-Request returns partial content', async () => {
  const res = await request(app)
    .get('/watch?series=Empowerment&page=1')
    .set('HX-Request', 'true');

  assert.equal(res.status, 200);
  assert.match(res.text, /Load video player|No videos matched your filters\./i);
});

test('GET /give returns 200 with giving heading', async () => {
  const res = await request(app).get('/give');

  assert.equal(res.status, 200);
  assert.match(res.text, /Give/i);
});

test('GET /events returns 200 with page heading', async () => {
  const res = await request(app).get('/events');

  assert.equal(res.status, 200);
  assert.match(res.text, /Events/i);
});

test('GET /events with HX-Request returns event list partial', async () => {
  const res = await request(app)
    .get('/events?past=0')
    .set('HX-Request', 'true');

  assert.equal(res.status, 200);
  assert.match(res.text, /No events available right now|list-group-item/i);
});

test('GET /videos/:id/player returns iframe partial for valid ID', async () => {
  const res = await request(app).get('/videos/dQw4w9WgXcQ/player');

  assert.equal(res.status, 200);
  assert.match(res.text, /youtube-nocookie\.com\/embed\/dQw4w9WgXcQ/i);
});

test('GET /calendar permanently redirects to /events', async () => {
  const res = await request(app).get('/calendar');

  assert.equal(res.status, 301);
  assert.equal(res.headers.location, '/events');
});

test('GET /leadership permanently redirects to /about', async () => {
  const res = await request(app).get('/leadership');

  assert.equal(res.status, 301);
  assert.equal(res.headers.location, '/about');
});

test('GET unknown route returns 404 page', async () => {
  const res = await request(app).get('/definitely-not-a-real-route');

  assert.equal(res.status, 404);
  assert.match(res.text, /Page not found/i);
});

test('GET each ministry page returns 200 with its name', async () => {
  const pages = {
    prison: 'Prison Ministry',
    housing: 'Halfway Houses',
    'kingdom-men': 'Kingdom Men Brotherhood',
    'community-impact': 'Community Impact Events'
  };

  for (const [slug, name] of Object.entries(pages)) {
    const res = await request(app).get(`/ministries/${slug}`);
    assert.equal(res.status, 200, slug);
    assert.match(res.text, new RegExp(`<h1[^>]*>${name}</h1>`));
  }
});

test('Unknown ministry returns 404', async () => {
  const res = await request(app).get('/ministries/not-a-ministry');
  assert.equal(res.status, 404);
});

test('Retired ministry URLs redirect permanently', async () => {
  const cases = {
    '/ministries/empowerment': '/watch',
    '/ministries/reach': '/watch',
    '/ministries/community-outreach': '/ministries/community-impact',
    '/community-outreach': '/ministries/community-impact'
  };

  for (const [from, to] of Object.entries(cases)) {
    const res = await request(app).get(from);
    assert.equal(res.status, 301, from);
    assert.equal(res.headers.location, to, from);
  }
});

test('GET /events filters by type and ignores unknown types', async () => {
  const filtered = await request(app).get('/events?type=retreat');
  assert.equal(filtered.status, 200);
  assert.match(filtered.text, /aria-current="page" href="\/events\?type=retreat"/);

  const unknown = await request(app).get('/events?type=bogus');
  assert.equal(unknown.status, 200);
  assert.match(unknown.text, /aria-current="page" href="\/events"/);
});

test('Event types normalize from labels and calendar categories', () => {
  const { normalizeType } = require('../lib/events-source');
  assert.equal(normalizeType('Monthly Giveaways'), 'giveaway');
  assert.equal(normalizeType(['Staff', 'Retreats']), 'retreat');
  assert.equal(normalizeType('outing'), 'community');
  assert.equal(normalizeType('worship'), '');
});

test('Pages no longer carry church-service wording', async () => {
  for (const path of ['/', '/about', '/events', '/watch', '/contact']) {
    const res = await request(app).get(path);
    assert.doesNotMatch(res.text, /Sunday Worship|Plan Your Visit|Hour of Empowerment<\/a><\/li>/, path);
  }
});

test('Theme script loads before the stylesheet and the toggle is present', async () => {
  const res = await request(app).get('/');
  const themeAt = res.text.indexOf('/js/theme.js');
  assert.ok(themeAt > 0 && themeAt < res.text.indexOf('/css/app.css'));
  assert.match(res.text, /data-theme-toggle/);

  const script = await request(app).get('/js/theme.js');
  assert.equal(script.status, 200);
});

test('GET /gallery lists photos with a viewer', async () => {
  const res = await request(app).get('/gallery');
  assert.equal(res.status, 200);
  assert.match(res.text, /<h1[^>]*>Gallery<\/h1>/);
  assert.match(res.text, /data-bs-target="#galleryViewer" data-index="0"/);
  assert.match(res.text, /id="galleryCarousel"/);
});

test('Gallery filters by category and paginates', () => {
  const { getGallery } = require('../lib/content');
  const all = getGallery();
  assert.ok(all.total > 0);

  const unknown = getGallery({ category: 'not-a-category' });
  assert.equal(unknown.category, '');
  assert.equal(unknown.total, all.total);

  const paged = getGallery({ pageSize: 2, page: 99 });
  assert.equal(paged.page, paged.totalPages);
  assert.ok(paged.items.length <= 2);
});

test('Contact page explains why a prayer request failed', async () => {
  const limited = await request(app).get('/contact?error=rate-limit').expect(200);
  assert.match(limited.text, /wait about 15 minutes/);
  const invalid = await request(app).get('/contact?error=validation').expect(200);
  assert.match(invalid.text, /valid email address/);
  const unknown = await request(app).get('/contact?error=%3Cb%3E').expect(200);
  assert.match(unknown.text, /can&#39;t be sent right now|can't be sent right now/);
  assert.doesNotMatch(unknown.text, /<b>/);
});

test('Events page always revalidates, and its list-only update is cached separately', async () => {
  const page = await request(app).get('/events');
  assert.equal(page.status, 200);
  assert.equal(page.headers['cache-control'], 'no-cache');
  assert.match(page.headers.vary || '', /HX-Request/i);
  // Live updates are only switched on for the Calendar API source.
  assert.doesNotMatch(page.text, /data-live-refresh/);

  const list = await request(app).get('/events').set('HX-Request', 'true');
  assert.equal(list.status, 200);
  assert.doesNotMatch(list.text, /<html/i);
});

test('no retired phone or fax numbers anywhere; email is the way to reach us', async () => {
  for (const path of ['/', '/contact', '/give', '/about']) {
    const res = await request(app).get(path).expect(200);
    assert.doesNotMatch(res.text, /562-613-7901|562-309-8929|tel:/, path);
  }
  const contact = await request(app).get('/contact');
  assert.match(contact.text, /mailto:chosenfewoutreach@gmail\.com\?subject=Request%20for%20help/);
  const limited = await request(app).get('/contact?error=rate-limit');
  assert.match(limited.text, /email us at chosenfewoutreach@gmail\.com/);
});
