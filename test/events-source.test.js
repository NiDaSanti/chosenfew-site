// Run in UTC, like most hosts, to catch time zone mistakes.
process.env.TZ = 'UTC';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { parseCalendarEvents, parseDescription, getEvents, clearEventsCache } = require('../lib/events-source');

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
