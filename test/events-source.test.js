// Run in UTC, like most hosts, to catch time zone mistakes.
process.env.TZ = 'UTC';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const {
  parseCalendarEvents, parseDescription, getEvents, clearEventsCache,
  parseApiEvents, loadEventsFromGoogleApi, getApiRefreshMs, startEventsAutoRefresh
} = require('../lib/events-source');

const ics = fs.readFileSync(path.join(__dirname, 'fixtures', 'calendar.ics'), 'utf8');
const window = { timeZone: 'America/Los_Angeles', from: new Date('2026-12-01'), to: new Date('2027-12-31') };

test('recurring events expand, skipping excluded dates and cancelled events', () => {
  const titles = parseCalendarEvents(ics, window).map((e) => `${e.title} ${e.date}`);
  assert.deepEqual(titles, [
    'Monthly Giveaway Sat, Jan 2, 2027, 7:00 PM – 9:00 PM',
    'Monthly Giveaway Sat, Mar 6, 2027, 7:00 PM – 9:00 PM',
    'Monthly Giveaway Sat, Apr 3, 2027, 7:00 PM – 9:00 PM',
    "Men's Retreat Fri, May 14 – Sun, May 16, 2027"
  ]);
});

test('all-day events stay on their calendar days in Pacific time', () => {
  const retreat = parseCalendarEvents(ics, window).find((e) => e.title === "Men's Retreat");
  assert.equal(retreat.dateValue, '2027-05-14T07:00:00.000Z'); // midnight May 14 in Los Angeles
  assert.equal(retreat.endValue, '2027-05-17T07:00:00.000Z'); // end of May 16 in Los Angeles
});

test('type, link and plain-text description come from the Google description', () => {
  const giveaway = parseCalendarEvents(ics, window)[0];
  assert.equal(giveaway.type, 'giveaway');
  assert.equal(giveaway.url, 'https://example.org/giveaway');
  assert.equal(giveaway.description, 'Groceries & clothing for families.');
  assert.equal(giveaway.location, '5200 Atlantic Avenue, Long Beach, CA');
});

test('a per-type calendar sets the type of events without one', () => {
  const retreat = parseCalendarEvents(ics, { ...window, defaultType: 'retreat' }).find((e) => e.title === "Men's Retreat");
  assert.equal(retreat.type, 'retreat');
});

test('descriptions drop markup and unknown Type lines stay as text', () => {
  assert.deepEqual(parseDescription('<b>Bring</b> a friend<br>Type: Potluck'), { text: 'Bring a friend\nType: Potluck', url: '', type: '' });
  assert.equal(parseDescription('').text, '');
});

test('getEvents reads the feed over HTTP and falls back to data/events.json when it fails', async (t) => {
  let fail = false;
  const server = http.createServer((req, res) => {
    if (fail) { res.writeHead(500); res.end(); return; }
    res.writeHead(200, { 'Content-Type': 'text/calendar' });
    res.end(ics);
  });
  await new Promise((resolve) => server.listen(0, resolve));
  t.after(() => server.close());
  const url = `http://127.0.0.1:${server.address().port}/basic.ics`;
  const env = { EVENTS_SOURCE: 'google-calendar', GOOGLE_CALENDAR_ICS_URL: url, EVENTS_LOOKBACK_DAYS: '3650', EVENTS_LOOKAHEAD_DAYS: '3650' };

  clearEventsCache();
  const events = await getEvents({ env });
  assert.equal(events.length, 4);
  assert.ok(events.every((e) => e.source === 'google-calendar'));

  // A failed refresh keeps serving the last good copy.
  fail = true;
  clearEventsCache();
  const warn = t.mock.method(console, 'warn', () => {});
  const fallback = await getEvents({ env });
  assert.ok(fallback.every((e) => e.source === 'json'));
  assert.equal(warn.mock.callCount(), 1);
  clearEventsCache();
});

test('an expired copy is served at once while one background refresh runs', async (t) => {
  let requests = 0;
  const server = http.createServer((req, res) => {
    requests += 1;
    setTimeout(() => {
      res.writeHead(200, { 'Content-Type': 'text/calendar' });
      res.end(ics);
    }, 150);
  });
  await new Promise((resolve) => server.listen(0, resolve));
  t.after(() => server.close());
  const env = {
    EVENTS_SOURCE: 'google-calendar',
    GOOGLE_CALENDAR_ICS_URL: `http://127.0.0.1:${server.address().port}/basic.ics`,
    EVENTS_LOOKBACK_DAYS: '3650',
    EVENTS_LOOKAHEAD_DAYS: '3650'
  };

  clearEventsCache();
  const first = await Promise.all([getEvents({ env }), getEvents({ env })]);
  assert.equal(requests, 1, 'visitors arriving together share one download');
  assert.equal(first[0].length, 4);

  // Jump past the cache lifetime.
  const realNow = Date.now;
  t.mock.method(Date, 'now', () => realNow() + 60 * 60 * 1000);
  const started = realNow();
  const stale = await Promise.all([getEvents({ env }), getEvents({ env })]);
  assert.ok(realNow() - started < 100, 'served without waiting for the calendar');
  assert.equal(stale[0], first[0]);

  await new Promise((resolve) => setTimeout(resolve, 400));
  assert.equal(requests, 2, 'exactly one background refresh');
  clearEventsCache();
});

// ---------- Google Calendar API source ----------

const apiItems = [
  {
    id: 'g1', iCalUID: 'giveaway@google.com', status: 'confirmed', summary: 'Monthly Giveaway',
    location: '5200 Atlantic Avenue, Long Beach, CA',
    description: 'Groceries &amp; clothing for families.<br>Type: Giveaway<br><a href="https://example.org/giveaway">Details</a>',
    start: { dateTime: '2027-01-02T19:00:00-08:00' }, end: { dateTime: '2027-01-02T21:00:00-08:00' }
  },
  { id: 'r1', summary: "Men's Retreat", start: { date: '2027-05-14' }, end: { date: '2027-05-17' } },
  { id: 'x1', status: 'cancelled', summary: 'Cancelled', start: { dateTime: '2027-01-09T19:00:00-08:00' } },
  { id: 'p1', visibility: 'private', summary: 'Private', start: { dateTime: '2027-01-10T19:00:00-08:00' } }
];

function fakeGoogle(pages, calls = []) {
  return async (url) => {
    calls.push(url);
    const token = new URL(url).searchParams.get('pageToken') || '';
    const page = pages[token];
    return { ok: true, status: 200, json: async () => page };
  };
}

test('Calendar API events read like iCal ones; cancelled and private ones are left out', () => {
  const events = parseApiEvents(apiItems, { timeZone: 'America/Los_Angeles' });
  assert.deepEqual(events.map((e) => `${e.title} ${e.date}`), [
    'Monthly Giveaway Sat, Jan 2, 2027, 7:00 PM – 9:00 PM',
    "Men's Retreat Fri, May 14 – Sun, May 16, 2027"
  ]);
  const [giveaway, retreat] = events;
  assert.equal(giveaway.type, 'giveaway');
  assert.equal(giveaway.description, 'Groceries & clothing for families.');
  assert.equal(giveaway.url, 'https://example.org/giveaway');
  assert.equal(giveaway.location, '5200 Atlantic Avenue, Long Beach, CA');
  assert.equal(giveaway.source, 'google-api');
  assert.equal(retreat.dateValue, '2027-05-14T07:00:00.000Z');
  assert.equal(retreat.endValue, '2027-05-17T07:00:00.000Z');
});

test('Calendar API: reads every page, per-type calendars set the type, the key stays in the request', async () => {
  const calls = [];
  const env = {
    GOOGLE_API_KEY: 'test-key',
    GOOGLE_CALENDAR_ID_RETREAT: 'abc@group.calendar.google.com',
    EVENTS_LOOKBACK_DAYS: '3650',
    EVENTS_LOOKAHEAD_DAYS: '3650'
  };
  const events = await loadEventsFromGoogleApi(env, fakeGoogle({
    '': { items: [apiItems[1]], nextPageToken: 'next' },
    next: { items: [{ id: 'r2', summary: 'Spring Retreat', start: { date: '2027-03-05' }, end: { date: '2027-03-06' } }] }
  }, calls));

  assert.equal(calls.length, 2);
  const url = new URL(calls[0]);
  assert.equal(url.pathname, '/calendar/v3/calendars/abc%40group.calendar.google.com/events');
  assert.equal(url.searchParams.get('singleEvents'), 'true');
  assert.equal(url.searchParams.get('key'), 'test-key');
  assert.deepEqual(events.map((e) => [e.title, e.type]), [['Spring Retreat', 'retreat'], ["Men's Retreat", 'retreat']]);
});

test('Calendar API errors explain the problem without showing the key', async () => {
  const failing = async () => ({ ok: false, status: 400, json: async () => ({ error: { message: 'API key not valid.' } }) });
  await assert.rejects(
    loadEventsFromGoogleApi({ GOOGLE_API_KEY: 'secret-key', GOOGLE_CALENDAR_ID: 'abc' }, failing),
    (error) => /400/.test(error.message) && /API key not valid/.test(error.message) && !error.message.includes('secret-key')
  );
  await assert.rejects(loadEventsFromGoogleApi({ GOOGLE_CALENDAR_ID: 'abc' }, failing), /GOOGLE_API_KEY/);
  await assert.rejects(loadEventsFromGoogleApi({ GOOGLE_API_KEY: 'k' }, failing), /calendar ID/);
});

test('Calendar API refreshes every minute by default, never faster than 15 seconds', () => {
  assert.equal(getApiRefreshMs({}), 60000);
  assert.equal(getApiRefreshMs({ EVENTS_API_REFRESH_SECONDS: '30' }), 30000);
  assert.equal(getApiRefreshMs({ EVENTS_API_REFRESH_SECONDS: '2' }), 15000);
  assert.equal(startEventsAutoRefresh({ EVENTS_SOURCE: 'google-calendar' }), null);
  const timer = startEventsAutoRefresh({ EVENTS_SOURCE: 'google-api' });
  assert.ok(timer);
  clearInterval(timer);
});
