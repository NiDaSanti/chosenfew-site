const fs = require('fs');
const path = require('path');

const DATA_EVENTS_PATH = path.join(__dirname, '..', 'data', 'events.json');
const DEFAULT_EVENT_SOURCE = 'json';
const DEFAULT_CACHE_TTL_MINUTES = 15;
const DEFAULT_TIMEZONE = 'America/Los_Angeles';
const DEFAULT_LOOKAHEAD_DAYS = 365;
const DEFAULT_LOOKBACK_DAYS = 30;
const DEFAULT_FETCH_TIMEOUT_MS = 8000;
const DEFAULT_API_REFRESH_SECONDS = 60;
const MIN_API_REFRESH_SECONDS = 15;
const CALENDAR_API_BASE = 'https://www.googleapis.com/calendar/v3/calendars/';
const MAX_API_PAGES = 10;
const MAX_DESCRIPTION_LENGTH = 600;

// Event types visitors can filter by on /events.
const EVENT_TYPES = {
	giveaway: 'Monthly Giveaway',
	community: 'Community Event',
	retreat: 'Retreat'
};

const EVENT_TYPE_ALIASES = {
	giveaway: 'giveaway',
	giveaways: 'giveaway',
	'monthly giveaway': 'giveaway',
	'monthly giveaways': 'giveaway',
	community: 'community',
	'community event': 'community',
	'community events': 'community',
	outing: 'community',
	outings: 'community',
	retreat: 'retreat',
	retreats: 'retreat'
};

// One general calendar plus an optional calendar per event type. Staff pick the
// type simply by choosing which calendar the event goes on.
const CALENDAR_ENV_VARS = [
	{ name: 'GOOGLE_CALENDAR_ICS_URL', type: '' },
	{ name: 'GOOGLE_CALENDAR_ICS_URL_GIVEAWAY', type: 'giveaway' },
	{ name: 'GOOGLE_CALENDAR_ICS_URL_COMMUNITY', type: 'community' },
	{ name: 'GOOGLE_CALENDAR_ICS_URL_RETREAT', type: 'retreat' }
];

// The same calendars read through the Google Calendar API (EVENTS_SOURCE=google-api),
// which has no publishing delay, unlike the public iCal address.
const API_CALENDAR_ENV_VARS = [
	{ name: 'GOOGLE_CALENDAR_ID', type: '' },
	{ name: 'GOOGLE_CALENDAR_ID_GIVEAWAY', type: 'giveaway' },
	{ name: 'GOOGLE_CALENDAR_ID_COMMUNITY', type: 'community' },
	{ name: 'GOOGLE_CALENDAR_ID_RETREAT', type: 'retreat' }
];

function normalizeType(value) {
	const values = Array.isArray(value) ? value : [value];

	for (const item of values) {
		const key = typeof item === 'string' ? item.trim().toLowerCase() : '';
		if (EVENT_TYPE_ALIASES[key]) return EVENT_TYPE_ALIASES[key];
	}

	return '';
}

let eventCache = {
	events: null,
	expiresAt: 0,
	source: DEFAULT_EVENT_SOURCE
};

function parsePositiveInt(value, fallback) {
	const parsed = Number.parseInt(String(value || '').trim(), 10);
	if (Number.isNaN(parsed) || parsed < 1) return fallback;
	return parsed;
}

// How often the Calendar API source re-reads Google (seconds, at least 15).
function getApiRefreshMs(env = process.env) {
	const seconds = parsePositiveInt(env.EVENTS_API_REFRESH_SECONDS, DEFAULT_API_REFRESH_SECONDS);
	return Math.max(seconds, MIN_API_REFRESH_SECONDS) * 1000;
}

function getCacheTtlMs(env = process.env, source = resolveEventSource(env)) {
	if (source === 'google-api') return getApiRefreshMs(env);
	const minutes = parsePositiveInt(env.EVENTS_CACHE_TTL_MINUTES, DEFAULT_CACHE_TTL_MINUTES);
	return minutes * 60 * 1000;
}

function getDateValue(event = {}) {
	if (typeof event.dateValue === 'string' && event.dateValue.trim()) {
		return event.dateValue;
	}

	if (typeof event.date === 'string' && event.date.trim()) {
		const parsed = Date.parse(event.date);
		if (!Number.isNaN(parsed)) {
			return new Date(parsed).toISOString();
		}
	}

	return '';
}

// When an event stops being "upcoming": its end if known, otherwise its start.
function getEndValue(event = {}) {
	if (typeof event.endValue === 'string' && event.endValue.trim()) {
		return event.endValue;
	}

	return getDateValue(event);
}

function sortEventsAscending(events = []) {
	return [...events].sort((a, b) => {
		const aDate = Date.parse(getDateValue(a));
		const bDate = Date.parse(getDateValue(b));

		if (Number.isNaN(aDate) && Number.isNaN(bDate)) return 0;
		if (Number.isNaN(aDate)) return 1;
		if (Number.isNaN(bDate)) return -1;

		return aDate - bDate;
	});
}

function normalizeText(value, fallback = '') {
	if (typeof value !== 'string') return fallback;
	const trimmed = value.trim();
	return trimmed || fallback;
}

function normalizeUrl(value) {
	if (typeof value !== 'string') return '';
	const trimmed = value.trim();
	if (!trimmed) return '';

	try {
		const parsed = new URL(trimmed);
		if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
			return parsed.toString();
		}
	} catch {
		return '';
	}

	return '';
}

// ---------- JSON source ----------

function normalizeJsonEvent(raw = {}) {
	const rawDate = normalizeText(raw.dateValue || raw.date, '');
	const parsed = Date.parse(rawDate);
	if (Number.isNaN(parsed)) return null;

	const dateValue = new Date(parsed).toISOString();
	const parsedEnd = Date.parse(normalizeText(raw.endValue || raw.end, ''));

	return {
		title: normalizeText(raw.title, '[Event title pending]'),
		date: normalizeText(raw.date, rawDate),
		dateValue,
		endValue: Number.isNaN(parsedEnd) ? '' : new Date(parsedEnd).toISOString(),
		allDay: raw.allDay === true,
		location: normalizeText(raw.location),
		description: normalizeText(raw.description),
		url: normalizeUrl(raw.url),
		type: normalizeType(raw.type),
		source: 'json'
	};
}

function loadEventsFromJson() {
	let parsed;

	try {
		const raw = fs.readFileSync(DATA_EVENTS_PATH, 'utf8');
		parsed = JSON.parse(raw);
	} catch (error) {
		throw new Error(`Failed to load events JSON: ${error.message}`);
	}

	if (!Array.isArray(parsed)) return [];

	const normalized = parsed
		.map((event) => normalizeJsonEvent(event))
		.filter(Boolean);

	return sortEventsAscending(normalized);
}

// ---------- Google Calendar source ----------

function getGoogleConfig(env = process.env) {
	const calendars = CALENDAR_ENV_VARS
		.map(({ name, type }) => ({ url: normalizeText(env[name], ''), type, name }))
		.filter((calendar) => calendar.url);

	return {
		calendars,
		timeZone: normalizeText(env.EVENTS_TIMEZONE, DEFAULT_TIMEZONE),
		lookaheadDays: parsePositiveInt(env.EVENTS_LOOKAHEAD_DAYS, DEFAULT_LOOKAHEAD_DAYS),
		lookbackDays: parsePositiveInt(env.EVENTS_LOOKBACK_DAYS, DEFAULT_LOOKBACK_DAYS),
		fetchTimeoutMs: parsePositiveInt(env.EVENTS_FETCH_TIMEOUT_MS, DEFAULT_FETCH_TIMEOUT_MS)
	};
}

const HTML_ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', '#39': "'" };

// Google Calendar descriptions are HTML. Turn them into plain text (the page
// escapes it again on output) and pull out the first link and any "Type:" line.
function parseDescription(value) {
	const html = typeof value === 'string' ? value : (value && typeof value.val === 'string' ? value.val : '');
	if (!html) return { text: '', url: '', type: '' };

	const hrefMatch = html.match(/<a\s[^>]*href="([^"]+)"[^>]*>[\s\S]*?<\/a>/i);
	// The first link becomes the event's "Event details" button, so drop its
	// text from the description instead of showing it twice.
	let text = (hrefMatch ? html.replace(hrefMatch[0], '') : html)
		.replace(/<br\s*\/?>/gi, '\n')
		.replace(/<\/(p|div|li|h[1-6])>/gi, '\n')
		.replace(/<li[^>]*>/gi, '• ')
		.replace(/<[^>]+>/g, '')
		.replace(/&(amp|lt|gt|quot|apos|nbsp|#39);/g, (_, name) => HTML_ENTITIES[name]);

	let type = '';
	text = text.replace(/^[ \t]*(?:type|category)[ \t]*:[ \t]*(.+)$\n?/gim, (line, label) => {
		type = type || normalizeType(label);
		return type ? '' : line;
	});
	text = text.replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();

	if (text.length > MAX_DESCRIPTION_LENGTH) {
		text = `${text.slice(0, MAX_DESCRIPTION_LENGTH).replace(/\s+\S*$/, '')}…`;
	}

	return { text, url: hrefMatch ? normalizeUrl(hrefMatch[1]) : '', type };
}

function formatParts(date, timeZone, options) {
	return new Intl.DateTimeFormat('en-US', { ...options, ...(timeZone ? { timeZone } : {}) }).format(date);
}

// All-day dates from node-ical sit at local midnight of the server, so read
// them with the server's own clock (timeZone undefined) to keep the right day.
function formatAllDay(start, end) {
	const lastDay = new Date(end.getTime() - 1);
	const sameDay = start.toDateString() === lastDay.toDateString() || lastDay < start;
	const dayOptions = { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' };

	if (sameDay) return formatParts(start, undefined, dayOptions);

	const startText = formatParts(start, undefined, { weekday: 'short', month: 'short', day: 'numeric' });
	return `${startText} – ${formatParts(lastDay, undefined, dayOptions)}`;
}

function formatTimed(start, end, timeZone) {
	const day = formatParts(start, timeZone, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' });
	const startTime = formatParts(start, timeZone, { hour: 'numeric', minute: '2-digit' });
	if (!end || end <= start) return `${day}, ${startTime}`;

	const endDay = formatParts(end, timeZone, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' });
	const endTime = formatParts(end, timeZone, { hour: 'numeric', minute: '2-digit' });
	return endDay === day ? `${day}, ${startTime} – ${endTime}` : `${day}, ${startTime} – ${endDay}, ${endTime}`;
}

// Convert a calendar day in `timeZone` to the instant that day ends there.
function endOfDayInZone(localDate, timeZone) {
	const target = Date.UTC(localDate.getFullYear(), localDate.getMonth(), localDate.getDate() + 1);
	let guess = target;
	for (let i = 0; i < 2; i++) {
		const parts = Object.fromEntries(
			new Intl.DateTimeFormat('en-US', {
				timeZone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit'
			}).formatToParts(new Date(guess)).map((p) => [p.type, p.value])
		);
		const asIfUtc = Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute);
		guess -= asIfUtc - target;
	}
	return new Date(guess);
}

function buildCalendarEvent(instance, { timeZone, defaultType, sourceName = 'google-calendar' }) {
	const source = instance.event || {};
	const start = instance.start;
	if (!(start instanceof Date) || Number.isNaN(start.getTime())) return null;

	const end = instance.end instanceof Date && !Number.isNaN(instance.end.getTime()) ? instance.end : null;
	const description = parseDescription(source.description);
	const isFullDay = Boolean(instance.isFullDay);
	const lastDay = isFullDay ? new Date((end || start).getTime() - (end ? 1 : 0)) : null;

	return {
		title: normalizeText(instance.summary || source.summary, '[Event title pending]'),
		date: isFullDay ? formatAllDay(start, end || new Date(start.getTime() + 864e5)) : formatTimed(start, end, timeZone),
		dateValue: isFullDay ? endOfDayInZone(new Date(start.getTime() - 1), timeZone).toISOString() : start.toISOString(),
		endValue: isFullDay ? endOfDayInZone(lastDay, timeZone).toISOString() : (end || start).toISOString(),
		allDay: isFullDay,
		location: normalizeText(source.location),
		description: description.text,
		url: normalizeUrl(source.url) || description.url,
		type: normalizeType(source.categories) || description.type || defaultType || '',
		uid: normalizeText(source.uid),
		source: sourceName
	};
}

// Parse one iCal feed into display-ready events within the date window.
function parseCalendarEvents(icsText, { timeZone = DEFAULT_TIMEZONE, from, to, defaultType = '' } = {}) {
	const ical = require('node-ical');
	const parsed = ical.sync.parseICS(icsText);
	const events = [];

	for (const entry of Object.values(parsed)) {
		if (!entry || entry.type !== 'VEVENT' || entry.status === 'CANCELLED') continue;

		const instances = ical.expandRecurringEvent(entry, { from, to, expandOngoing: true });
		for (const instance of instances) {
			const event = buildCalendarEvent(instance, { timeZone, defaultType });
			if (event) events.push(event);
		}
	}

	return events;
}

async function fetchCalendarText(url, timeoutMs) {
	const response = await fetch(url, {
		signal: AbortSignal.timeout(timeoutMs),
		headers: { Accept: 'text/calendar' }
	});

	if (!response.ok) {
		throw new Error(`calendar feed responded ${response.status}`);
	}

	return response.text();
}

async function loadEventsFromGoogleCalendar(env = process.env) {
	const { calendars, timeZone, lookaheadDays, lookbackDays, fetchTimeoutMs } = getGoogleConfig(env);
	if (calendars.length === 0) {
		throw new Error('No Google Calendar feed is set (GOOGLE_CALENDAR_ICS_URL or a per-type URL).');
	}

	const now = Date.now();
	const from = new Date(now - lookbackDays * 864e5);
	const to = new Date(now + lookaheadDays * 864e5);

	// If any feed fails, fail the whole refresh so the last good copy is kept
	// rather than silently dropping one calendar's events.
	const perCalendar = await Promise.all(calendars.map(async (calendar) => {
		const text = await fetchCalendarText(calendar.url, fetchTimeoutMs);
		return parseCalendarEvents(text, { timeZone, from, to, defaultType: calendar.type });
	}));

	const seen = new Set();
	const events = perCalendar.flat().filter((event) => {
		const key = `${event.uid}|${event.dateValue}`;
		if (event.uid && seen.has(key)) return false;
		seen.add(key);
		return true;
	});

	return sortEventsAscending(events);
}

// ---------- Google Calendar API source ----------

function getApiConfig(env = process.env) {
	const calendars = API_CALENDAR_ENV_VARS
		.map(({ name, type }) => ({ id: normalizeText(env[name], ''), type, name }))
		.filter((calendar) => calendar.id);

	return {
		apiKey: normalizeText(env.GOOGLE_API_KEY, ''),
		calendars,
		timeZone: normalizeText(env.EVENTS_TIMEZONE, DEFAULT_TIMEZONE),
		lookaheadDays: parsePositiveInt(env.EVENTS_LOOKAHEAD_DAYS, DEFAULT_LOOKAHEAD_DAYS),
		lookbackDays: parsePositiveInt(env.EVENTS_LOOKBACK_DAYS, DEFAULT_LOOKBACK_DAYS),
		fetchTimeoutMs: parsePositiveInt(env.EVENTS_FETCH_TIMEOUT_MS, DEFAULT_FETCH_TIMEOUT_MS)
	};
}

// "2027-05-14" -> midnight on that day by the server's clock, the same way
// node-ical reads all-day dates, so both sources format them identically.
function parseAllDayDate(value) {
	const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value || ''));
	return match ? new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3])) : null;
}

function parseApiTime(value = {}) {
	if (value.dateTime) {
		const date = new Date(value.dateTime);
		return Number.isNaN(date.getTime()) ? null : { date, isFullDay: false };
	}
	const date = parseAllDayDate(value.date);
	return date ? { date, isFullDay: true } : null;
}

// Turn Calendar API items into display-ready events. Cancelled and private
// events are left out (a private event on a public calendar has no details).
function parseApiEvents(items, { timeZone = DEFAULT_TIMEZONE, defaultType = '' } = {}) {
	const events = [];

	for (const item of Array.isArray(items) ? items : []) {
		if (!item || item.status === 'cancelled') continue;
		if (item.visibility === 'private' || item.visibility === 'confidential') continue;

		const start = parseApiTime(item.start);
		if (!start) continue;
		const end = parseApiTime(item.end);

		const event = buildCalendarEvent({
			start: start.date,
			end: end ? end.date : null,
			isFullDay: start.isFullDay,
			summary: item.summary,
			event: {
				description: item.description,
				location: item.location,
				uid: item.iCalUID || item.id
			}
		}, { timeZone, defaultType, sourceName: 'google-api' });

		if (event) events.push(event);
	}

	return events;
}

async function fetchApiItems(calendar, { apiKey, timeZone, fetchTimeoutMs, from, to }, fetchImpl) {
	const items = [];
	let pageToken = '';

	for (let page = 0; page < MAX_API_PAGES; page++) {
		const params = new URLSearchParams({
			key: apiKey,
			singleEvents: 'true', // Google expands repeating events and applies deleted dates
			orderBy: 'startTime',
			showDeleted: 'false',
			timeMin: from.toISOString(),
			timeMax: to.toISOString(),
			timeZone,
			maxResults: '2500'
		});
		if (pageToken) params.set('pageToken', pageToken);

		const response = await fetchImpl(`${CALENDAR_API_BASE}${encodeURIComponent(calendar.id)}/events?${params}`, {
			signal: AbortSignal.timeout(fetchTimeoutMs),
			headers: { Accept: 'application/json' }
		});

		let body = null;
		try {
			body = await response.json();
		} catch {
			body = null;
		}

		if (!response.ok) {
			// Google's message (e.g. "API key not valid") never contains the key.
			const reason = body && body.error && body.error.message ? `: ${body.error.message}` : '';
			throw new Error(`Calendar API responded ${response.status} for ${calendar.name}${reason}`);
		}

		items.push(...((body && body.items) || []));
		pageToken = body && body.nextPageToken;
		if (!pageToken) break;
	}

	return items;
}

async function loadEventsFromGoogleApi(env = process.env, fetchImpl = fetch) {
	const config = getApiConfig(env);
	if (!config.apiKey) throw new Error('GOOGLE_API_KEY is not set.');
	if (config.calendars.length === 0) {
		throw new Error('No calendar ID is set (GOOGLE_CALENDAR_ID or a per-type ID).');
	}

	const now = Date.now();
	const from = new Date(now - config.lookbackDays * 864e5);
	const to = new Date(now + config.lookaheadDays * 864e5);

	// As with iCal feeds: if one calendar fails, keep the last good copy.
	const perCalendar = await Promise.all(config.calendars.map(async (calendar) => {
		const items = await fetchApiItems(calendar, { ...config, from, to }, fetchImpl);
		return parseApiEvents(items, { timeZone: config.timeZone, defaultType: calendar.type });
	}));

	const seen = new Set();
	const events = perCalendar.flat().filter((event) => {
		const key = `${event.uid}|${event.dateValue}`;
		if (event.uid && seen.has(key)) return false;
		seen.add(key);
		return true;
	});

	return sortEventsAscending(events);
}

// ---------- Source selection + cache ----------

function resolveEventSource(env = process.env) {
	const requested = normalizeText(env.EVENTS_SOURCE, DEFAULT_EVENT_SOURCE).toLowerCase();
	if (requested === 'google-calendar' || requested === 'google-api') return requested;
	return DEFAULT_EVENT_SOURCE;
}

async function getFreshEvents(source, env = process.env) {
	if (source === 'google-calendar') {
		return loadEventsFromGoogleCalendar(env);
	}

	if (source === 'google-api') {
		return loadEventsFromGoogleApi(env);
	}

	return loadEventsFromJson();
}

// One refresh at a time, shared by every visitor who arrives meanwhile.
let inflight = null;

// Cache policy ("stale while revalidate"): a fresh copy is returned at once; an
// expired copy is also returned at once while a refresh runs in the
// background, so visitors never wait on Google. Only the very first load,
// with nothing cached yet, waits (and is started at server start-up).
async function getEvents(options = {}) {
	const env = options.env || process.env;
	const source = resolveEventSource(env);
	const hasCopy = eventCache.events && eventCache.source === source;

	if (hasCopy && eventCache.expiresAt > Date.now()) {
		return eventCache.events;
	}

	const promise = startRefresh(source, env);
	return hasCopy ? eventCache.events : promise;
}

function startRefresh(source, env) {
	if (!inflight || inflight.source !== source) {
		const promise = refreshEvents(source, env).finally(() => {
			if (inflight && inflight.promise === promise) inflight = null;
		});
		inflight = { source, promise };
	}
	return inflight.promise;
}

// With the Calendar API source, re-read Google on a timer as well, so the
// copy is never older than the refresh interval, even between visits.
// Returns the timer (or null when the source isn't google-api).
function startEventsAutoRefresh(env = process.env) {
	if (resolveEventSource(env) !== 'google-api') return null;
	const timer = setInterval(() => {
		startRefresh('google-api', env).catch(() => {});
	}, getApiRefreshMs(env));
	timer.unref();
	return timer;
}

async function refreshEvents(source, env) {
	const now = Date.now();
	const ttlMs = getCacheTtlMs(env, source);

	try {
		const events = await getFreshEvents(source, env);
		eventCache = {
			events,
			expiresAt: now + ttlMs,
			source
		};
		return events;
	} catch (error) {
		console.warn(`[events] source "${source}" failed: ${error.message}`);

		if (eventCache.events && eventCache.source === source) {
			// Keep serving the last good copy, and retry in a minute.
			eventCache.expiresAt = now + 60 * 1000;
			return eventCache.events;
		}

		if (source !== 'json') {
			// No good copy yet: show data/events.json, and keep it for a minute so
			// every visitor does not wait on another failing calendar request.
			const fallback = loadEventsFromJson();
			eventCache = {
				events: fallback,
				expiresAt: now + 60 * 1000,
				source
			};
			return fallback;
		}

		return [];
	}
}

function clearEventsCache() {
	inflight = null;
	eventCache = {
		events: null,
		expiresAt: 0,
		source: DEFAULT_EVENT_SOURCE
	};
}

module.exports = {
	EVENT_TYPES,
	CALENDAR_ENV_VARS,
	API_CALENDAR_ENV_VARS,
	normalizeType,
	getEvents,
	startEventsAutoRefresh,
	getApiRefreshMs,
	clearEventsCache,
	resolveEventSource,
	getGoogleConfig,
	getDateValue,
	getEndValue,
	parseCalendarEvents,
	parseDescription,
	loadEventsFromGoogleCalendar,
	parseApiEvents,
	loadEventsFromGoogleApi
};
