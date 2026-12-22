const fs = require('fs');
const path = require('path');
const { getEvents: getEventsFromSource, getDateValue, getEndValue } = require('./events-source');

const DATA_DIR = path.join(__dirname, '..', 'data');
const FILES = ['site', 'leaders', 'ministries', 'schedule', 'events', 'partners', 'videos', 'gallery'];

let contentCache;

function readJsonFile(fileName) {
	const filePath = path.join(DATA_DIR, `${fileName}.json`);

	try {
		const raw = fs.readFileSync(filePath, 'utf8');
		return JSON.parse(raw);
	} catch (error) {
		throw new Error(`Failed to load data/${fileName}.json: ${error.message}`);
	}
}

function sortEventsAscending(events = []) {
	return [...events].sort((a, b) => {
		const aDate = Date.parse(a?.date || '');
		const bDate = Date.parse(b?.date || '');

		if (Number.isNaN(aDate) && Number.isNaN(bDate)) return 0;
		if (Number.isNaN(aDate)) return 1;
		if (Number.isNaN(bDate)) return -1;

		return aDate - bDate;
	});
}

function loadContent() {
	const loaded = FILES.reduce((acc, file) => {
		acc[file] = readJsonFile(file);
		return acc;
	}, {});

	loaded.events = sortEventsAscending(Array.isArray(loaded.events) ? loaded.events : []);
	loaded.videos = Array.isArray(loaded.videos) ? loaded.videos : [];
	loaded.ministries = Array.isArray(loaded.ministries) ? loaded.ministries : [];
	loaded.gallery = Array.isArray(loaded.gallery) ? loaded.gallery.filter((photo) => photo && photo.src) : [];
	loaded.site = loaded.site && typeof loaded.site === 'object' ? loaded.site : {};

	contentCache = loaded;
	return contentCache;
}

function ensureContentLoaded() {
	if (!contentCache) {
		loadContent();
	}

	return contentCache;
}

function getContent() {
	return ensureContentLoaded();
}

function getSite() {
	return ensureContentLoaded().site;
}

function getMinistryBySlug(slug) {
	const ministries = ensureContentLoaded().ministries;
	return ministries.find((m) => m?.slug === slug) || null;
}

function getMinistries() {
	return ensureContentLoaded().ministries;
}

function getLeaders() {
	const leaders = ensureContentLoaded().leaders;
	return Array.isArray(leaders) ? leaders : [];
}

function getEvents() {
	return getEventsFromSource();
}

async function getEventsByPastFlag(showPast = false, type = '') {
	const now = Date.now();
	const events = await getEvents();

	const filtered = events.filter((event) => {
		// An event stays "upcoming" until it ends, so today's events don't vanish at their start time.
		const eventEnd = Date.parse(getEndValue(event));

		if (Number.isNaN(eventEnd) || Number.isNaN(Date.parse(getDateValue(event)))) {
			return false;
		}

		if (type && event.type !== type) {
			return false;
		}

		return showPast ? eventEnd < now : eventEnd >= now;
	});

	if (showPast) {
		return [...filtered].reverse();
	}

	return filtered;
}

function getVideos() {
	return ensureContentLoaded().videos;
}

// Entries still carrying "[... Placeholder]" titles are drafts: keep them off the site.
function getPublishedVideos() {
	return getVideos().filter((video) => !/^\[.*placeholder/i.test(String(video?.title || '')));
}

function hasPublishedVideos() {
	return getPublishedVideos().length > 0;
}

function getVideoById(id) {
	if (!id) return null;
	return getVideos().find((video) => video?.id === id) || null;
}

function parsePositiveInt(value, fallback = 1) {
	const parsed = Number.parseInt(value, 10);
	if (Number.isNaN(parsed) || parsed < 1) return fallback;
	return parsed;
}

function getWatchResults({ series, speaker, page = 1, pageSize = 12 } = {}) {
	const normalizedSeries = typeof series === 'string' ? series.trim().toLowerCase() : '';
	const normalizedSpeaker = typeof speaker === 'string' ? speaker.trim().toLowerCase() : '';
	const normalizedPage = parsePositiveInt(page, 1);
	const normalizedPageSize = parsePositiveInt(pageSize, 12);

	const filtered = getPublishedVideos().filter((video) => {
		const videoSeries = String(video?.series || '').toLowerCase();
		const videoSpeaker = String(video?.speaker || '').toLowerCase();

		const seriesMatch = !normalizedSeries || videoSeries === normalizedSeries;
		const speakerMatch = !normalizedSpeaker || videoSpeaker === normalizedSpeaker;

		return seriesMatch && speakerMatch;
	});

	const total = filtered.length;
	const totalPages = Math.max(1, Math.ceil(total / normalizedPageSize));
	const currentPage = Math.min(normalizedPage, totalPages);
	const start = (currentPage - 1) * normalizedPageSize;
	const paged = filtered.slice(start, start + normalizedPageSize);

	return {
		items: paged,
		total,
		page: currentPage,
		pageSize: normalizedPageSize,
		totalPages,
		filters: {
			series: normalizedSeries,
			speaker: normalizedSpeaker
		}
	};
}

function galleryCategorySlug(label) {
	return String(label || '').trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
}

// Gallery photos picked by src, in the order given (unknown srcs are skipped).
function getGalleryPhotos(srcs = []) {
	const gallery = ensureContentLoaded().gallery;
	return (Array.isArray(srcs) ? srcs : [])
		.map((src) => gallery.find((photo) => photo.src === src))
		.filter(Boolean)
		.map((photo) => ({ ...photo, categorySlug: galleryCategorySlug(photo.category) }));
}

// Photos for /gallery: optional category filter (by slug) and pagination.
function getGallery({ category = '', page = 1, pageSize = 36 } = {}) {
	const photos = ensureContentLoaded().gallery.map((photo) => ({
		...photo,
		categorySlug: galleryCategorySlug(photo.category)
	}));

	const categories = [];
	for (const photo of photos) {
		if (photo.categorySlug && !categories.some((c) => c.slug === photo.categorySlug)) {
			categories.push({ slug: photo.categorySlug, label: photo.category.trim() });
		}
	}

	const activeCategory = categories.some((c) => c.slug === category) ? category : '';
	const filtered = activeCategory ? photos.filter((p) => p.categorySlug === activeCategory) : photos;
	const size = parsePositiveInt(pageSize, 24);
	const totalPages = Math.max(1, Math.ceil(filtered.length / size));
	const currentPage = Math.min(parsePositiveInt(page, 1), totalPages);

	return {
		items: filtered.slice((currentPage - 1) * size, currentPage * size),
		total: filtered.length,
		page: currentPage,
		totalPages,
		category: activeCategory,
		categories
	};
}

function getVideoFilterOptions() {
	const videos = getPublishedVideos();

	const series = [...new Set(videos.map((v) => String(v?.series || '').trim()).filter(Boolean))].sort();
	const speakers = [...new Set(videos.map((v) => String(v?.speaker || '').trim()).filter(Boolean))].sort();

	return {
		series,
		speakers
	};
}

module.exports = {
	loadContent,
	getContent,
	getSite,
	getMinistryBySlug,
	getMinistries,
	getLeaders,
	getEvents,
	getEventsByPastFlag,
	getVideos,
	getVideoById,
	hasPublishedVideos,
	getWatchResults,
	getVideoFilterOptions,
	getGallery,
	getGalleryPhotos
};
