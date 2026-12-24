// Prayer Space: a public wall of prayers, each one a star.
//
//   GET  /prayer-space                 the page (stars + a readable list + the form)
//   POST /prayer-space                 post a prayer; it is shown at once
//   POST /prayer-space/:id/prayed      "I prayed for this" (+1, rate limited)
//
// This is separate from the private prayer request form on the Contact page:
// nothing here is emailed, and nothing from that form is stored here. Emails,
// phone numbers and links are removed from posted prayers before saving.
// To take a prayer down, set its status to 'hidden' in the database.
const express = require('express');
const { rateLimit } = require('express-rate-limit');
const { getPrayerStore, isPrayerId } = require('../lib/prayer-store');
const { toPublicPrayerText, toDisplayName, PUBLIC_TEXT_MAX, DISPLAY_NAME_MAX } = require('../lib/prayer-space');
const { hasCrossSiteOrigin } = require('../lib/same-origin');
const { getSite } = require('../lib/content');

const router = express.Router();

const PRAYER_LIST_LIMIT = 300;

// What the page says after posting (?shared=1 or ?error=<code>).
const POST_ERRORS = {
	validation: `Please write your prayer (up to ${PUBLIC_TEXT_MAX} characters), then try again.`,
	'rate-limit': 'You have posted several prayers in a short time. Please wait about 15 minutes and try again.',
	security: "We couldn't verify your post. Please reload this page and try again.",
	service: "Your prayer couldn't be saved right now. Please try again in a few minutes."
};

function pageTitle(label) {
	return `${label} | ${getSite().siteName || 'Chosen Few Outreach Ministries'}`;
}

const DATE_FORMAT = new Intl.DateTimeFormat('en-US', {
	month: 'long',
	day: 'numeric',
	year: 'numeric',
	timeZone: process.env.EVENTS_TIMEZONE || 'America/Los_Angeles'
});

function toView(prayer) {
	return {
		id: prayer.id,
		text: prayer.text,
		displayName: prayer.displayName,
		date: DATE_FORMAT.format(prayer.createdAt),
		isoDate: prayer.createdAt.toISOString(),
		prayedCount: prayer.prayedCount
	};
}

router.get('/prayer-space', async (req, res) => {
	let prayers = [];
	let unavailable = false;
	try {
		prayers = (await getPrayerStore().listApproved(PRAYER_LIST_LIMIT)).map(toView);
	} catch (error) {
		console.error(`Prayer Space list failed (${error?.code || 'UNKNOWN'}).`);
		unavailable = true;
	}

	// Always check with the server, so a new prayer shows on the next load.
	res.set('Cache-Control', 'no-cache');
	return res.render('pages/prayer-space', {
		title: pageTitle('Prayer Space: Free Online Prayer Wall'),
		prayers,
		unavailable,
		shared: req.query.shared === '1',
		postError: req.query.error ? (POST_ERRORS[req.query.error] || POST_ERRORS.service) : null,
		textMax: PUBLIC_TEXT_MAX,
		nameMax: DISPLAY_NAME_MAX
	});
});

function backToForm(res, code) {
	return res.redirect(303, `/prayer-space?error=${code}#share-prayer`);
}

const postLimiter = rateLimit({
	windowMs: 15 * 60 * 1000,
	max: 5,
	standardHeaders: true,
	legacyHeaders: false,
	handler: (req, res) => backToForm(res, 'rate-limit')
});

router.post('/prayer-space', postLimiter, async (req, res) => {
	if (hasCrossSiteOrigin(req)) return backToForm(res, 'security');

	const rawText = typeof req.body?.prayer === 'string' ? req.body.prayer.trim() : '';
	const rawName = typeof req.body?.displayName === 'string' ? req.body.displayName : '';
	const website = typeof req.body?.website === 'string' ? req.body.website.trim() : '';

	// Honeypot: pretend it worked, save nothing.
	if (website) return res.redirect(303, '/prayer-space?shared=1');

	if (!rawText || rawText.length > PUBLIC_TEXT_MAX * 2 || rawName.length > DISPLAY_NAME_MAX * 2) {
		return backToForm(res, 'validation');
	}

	const text = toPublicPrayerText(rawText);
	if (!text.replace(/\[removed\]/g, '').trim()) return backToForm(res, 'validation');

	try {
		const id = await getPrayerStore().add({ text, displayName: toDisplayName(rawName) });
		return res.redirect(303, `/prayer-space?shared=1&new=${id}#prayer-sky`);
	} catch (error) {
		console.error(`Prayer Space save failed (${error?.code || 'UNKNOWN'}).`);
		return backToForm(res, 'service');
	}
});

const prayedLimiter = rateLimit({
	windowMs: 15 * 60 * 1000,
	max: 30,
	standardHeaders: true,
	legacyHeaders: false,
	handler: (req, res) => res.status(429).json({ error: 'rate-limit' })
});

router.post('/prayer-space/:id/prayed', prayedLimiter, async (req, res) => {
	res.set('Cache-Control', 'no-store');
	if (hasCrossSiteOrigin(req)) return res.status(403).json({ error: 'security' });
	if (!isPrayerId(req.params.id)) return res.status(404).json({ error: 'not-found' });

	try {
		const count = await getPrayerStore().addPrayed(req.params.id);
		if (count === null) return res.status(404).json({ error: 'not-found' });
		return res.json({ count });
	} catch {
		return res.status(503).json({ error: 'service' });
	}
});

module.exports = router;
