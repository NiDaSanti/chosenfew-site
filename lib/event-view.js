// Display helpers for the Events page: the date tile (MAR / 19 / FRI), a short
// time line, and an .ics file so visitors can add an event to any calendar app
// (Apple, Google, Outlook) without the site storing anything.
const crypto = require('crypto');
const { getDateValue, getEndValue } = require('./events-source');

const DEFAULT_TIMEZONE = 'America/Los_Angeles';

function resolveTimeZone(env = process.env) {
	const value = typeof env.EVENTS_TIMEZONE === 'string' ? env.EVENTS_TIMEZONE.trim() : '';
	return value || DEFAULT_TIMEZONE;
}

function parts(date, timeZone, options) {
	return Object.fromEntries(
		new Intl.DateTimeFormat('en-US', { timeZone, ...options }).formatToParts(date).map((p) => [p.type, p.value])
	);
}

// "2027-03-19" for the day `date` falls on in `timeZone`.
function dayKey(date, timeZone) {
	const p = parts(date, timeZone, { year: 'numeric', month: '2-digit', day: '2-digit' });
	return `${p.year}-${p.month}-${p.day}`;
}

function timeOf(date, timeZone) {
	return new Intl.DateTimeFormat('en-US', { timeZone, hour: 'numeric', minute: '2-digit' }).format(date);
}

// A short, stable id for one occurrence of an event (recurring events share a
// calendar UID, so the start time is part of it).
function eventKey(event) {
	const base = `${event.uid || event.title || ''}|${getDateValue(event)}`;
	return crypto.createHash('sha1').update(base).digest('hex').slice(0, 16);
}

function toEventCard(event, { timeZone = resolveTimeZone(), now = new Date() } = {}) {
	const start = new Date(getDateValue(event));
	if (Number.isNaN(start.getTime())) return { ...event, tile: null, timeText: event.date, key: eventKey(event) };

	const endRaw = new Date(getEndValue(event));
	const end = Number.isNaN(endRaw.getTime()) ? start : endRaw;
	// An all-day event ends at midnight after its last day.
	const lastMoment = event.allDay && end > start ? new Date(end.getTime() - 1) : end;
	const sameDay = dayKey(start, timeZone) === dayKey(lastMoment, timeZone);

	const p = parts(start, timeZone, { year: 'numeric', month: 'short', day: 'numeric', weekday: 'short' });
	const thisYear = parts(now, timeZone, { year: 'numeric' }).year;

	let timeText;
	if (!sameDay) {
		timeText = event.date;
	} else if (event.allDay) {
		timeText = 'All day';
	} else if (end > start) {
		timeText = new Intl.DateTimeFormat('en-US', { timeZone, hour: 'numeric', minute: '2-digit' }).formatRange(start, end);
	} else {
		timeText = timeOf(start, timeZone);
	}

	return {
		...event,
		key: eventKey(event),
		tile: {
			month: p.month.toUpperCase(),
			day: p.day,
			weekday: p.weekday,
			year: p.year !== thisYear ? p.year : ''
		},
		timeText
	};
}

// ---------- .ics ----------

function icsEscape(value) {
	return String(value || '')
		.replace(/\\/g, '\\\\')
		.replace(/;/g, '\\;')
		.replace(/,/g, '\\,')
		.replace(/\r?\n/g, '\\n');
}

// Lines longer than 75 bytes are folded onto continuation lines (RFC 5545).
function foldLine(line) {
	const out = [];
	let current = '';
	let bytes = 0;
	for (const ch of line) {
		const size = Buffer.byteLength(ch);
		if (bytes + size > (out.length ? 74 : 75)) {
			out.push(current);
			current = '';
			bytes = 0;
		}
		current += ch;
		bytes += size;
	}
	out.push(current);
	return out.join('\r\n ');
}

const utcStamp = (date) => date.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
const dateStamp = (date, timeZone) => dayKey(date, timeZone).replace(/-/g, '');

function buildIcs(event, { timeZone = resolveTimeZone(), host = 'chosenfewoutreachministries.com', now = new Date() } = {}) {
	const start = new Date(getDateValue(event));
	const endRaw = new Date(getEndValue(event));
	const end = Number.isNaN(endRaw.getTime()) || endRaw <= start ? null : endRaw;

	const lines = [
		'BEGIN:VCALENDAR',
		'VERSION:2.0',
		'PRODID:-//Chosen Few Outreach Ministries//Events//EN',
		'CALSCALE:GREGORIAN',
		'METHOD:PUBLISH',
		'BEGIN:VEVENT',
		`UID:${eventKey(event)}@${host}`,
		`DTSTAMP:${utcStamp(now)}`
	];

	if (event.allDay) {
		lines.push(`DTSTART;VALUE=DATE:${dateStamp(start, timeZone)}`);
		lines.push(`DTEND;VALUE=DATE:${dateStamp(end || new Date(start.getTime() + 864e5), timeZone)}`);
	} else {
		lines.push(`DTSTART:${utcStamp(start)}`);
		lines.push(`DTEND:${utcStamp(end || new Date(start.getTime() + 60 * 60 * 1000))}`);
	}

	lines.push(`SUMMARY:${icsEscape(event.title)}`);
	if (event.location) lines.push(`LOCATION:${icsEscape(event.location)}`);
	if (event.description) lines.push(`DESCRIPTION:${icsEscape(event.description)}`);
	if (event.url) lines.push(`URL:${event.url}`);
	lines.push('END:VEVENT', 'END:VCALENDAR');

	return `${lines.map(foldLine).join('\r\n')}\r\n`;
}

module.exports = { toEventCard, buildIcs, eventKey, resolveTimeZone };
