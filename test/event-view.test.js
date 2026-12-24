const test = require('node:test');
const assert = require('node:assert/strict');
const request = require('supertest');

const { toEventCard, buildIcs, eventKey } = require('../lib/event-view');

const TZ = 'America/Los_Angeles';
const NOW = new Date('2026-12-24T12:00:00Z');

const timed = {
	title: "Men's Conference",
	date: 'Fri, Mar 19, 2027, 7:30 PM – 10:00 PM',
	dateValue: '2027-03-20T02:30:00.000Z',
	endValue: '2027-03-20T05:00:00.000Z',
	allDay: false,
	location: '5200 Atlantic Ave, Long Beach, CA',
	description: 'Line one\nPrice: $7; lunch, included',
	uid: 'abc@google.com'
};

test('date tile and time line use the ministry time zone', () => {
	const card = toEventCard(timed, { timeZone: TZ, now: NOW });
	assert.deepEqual(card.tile, { month: 'MAR', day: '19', weekday: 'Fri', year: '2027' });
	assert.match(card.timeText, /^7:30\s*–\s*10:00\sPM$/);
	assert.match(card.key, /^[0-9a-f]{16}$/);

	const sameYear = toEventCard(timed, { timeZone: TZ, now: new Date('2027-01-05T12:00:00Z') });
	assert.equal(sameYear.tile.year, '');
});

test('all-day and multi-day events get the right time line', () => {
	const oneDay = toEventCard({
		title: 'Giveaway', date: 'Sat, Apr 3, 2027', allDay: true,
		dateValue: '2027-04-03T07:00:00.000Z', endValue: '2027-04-04T07:00:00.000Z'
	}, { timeZone: TZ, now: NOW });
	assert.equal(oneDay.timeText, 'All day');
	assert.equal(oneDay.tile.day, '3');

	const retreat = toEventCard({
		title: 'Retreat', date: 'Fri, May 14 – Sun, May 16, 2027', allDay: true,
		dateValue: '2027-05-14T07:00:00.000Z', endValue: '2027-05-17T07:00:00.000Z'
	}, { timeZone: TZ, now: NOW });
	assert.equal(retreat.timeText, 'Fri, May 14 – Sun, May 16, 2027');
});

test('recurring occurrences get different keys', () => {
	const next = { ...timed, dateValue: '2027-04-17T02:30:00.000Z' };
	assert.notEqual(eventKey(timed), eventKey(next));
});

test('.ics file is valid and escapes text', () => {
	const ics = buildIcs(timed, { timeZone: TZ, host: 'example.org', now: NOW });
	assert.match(ics, /^BEGIN:VCALENDAR\r\n/);
	assert.match(ics, /\r\nDTSTART:20270320T023000Z\r\n/);
	assert.match(ics, /\r\nDTEND:20270320T050000Z\r\n/);
	assert.match(ics, /\r\nLOCATION:5200 Atlantic Ave\\, Long Beach\\, CA\r\n/);
	assert.match(ics, /DESCRIPTION:Line one\\nPrice: \$7\\; lunch\\, included/);
	assert.match(ics, /END:VCALENDAR\r\n$/);
	for (const line of ics.split('\r\n')) assert.ok(Buffer.byteLength(line) <= 75, line);

	const allDay = buildIcs({ ...timed, allDay: true, dateValue: '2027-04-03T07:00:00.000Z', endValue: '2027-04-04T07:00:00.000Z' }, { timeZone: TZ, now: NOW });
	assert.match(allDay, /DTSTART;VALUE=DATE:20270403\r\nDTEND;VALUE=DATE:20270404/);
});

test('unknown or malformed .ics links are 404', async () => {
	const app = require('../server');
	await request(app).get('/events/0123456789abcdef.ics').expect(404);
	await request(app).get('/events/not-a-key.ics').expect(404);
});
