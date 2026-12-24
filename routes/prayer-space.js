// Prayer Space: every approved prayer is a star.
//
//   GET  /prayer-space                 the page (stars + a readable list)
//   POST /prayer-space/:id/prayed      "I prayed for this" (+1, rate limited)
//   GET  /prayer-space/review          team link from the email: confirm page
//   POST /prayer-space/review          team confirms approve / hide
//
// The review links are signed (PRAYER_ADMIN_SECRET). Opening one only shows a
// confirmation page; nothing changes until the button is pressed, so email
// link scanners can't approve a prayer by visiting the link.
const express = require('express');
const { rateLimit } = require('express-rate-limit');
const { getPrayerStore, isPrayerId } = require('../lib/prayer-store');
const { verifyReview, getAdminSecret } = require('../lib/prayer-space');
const { hasCrossSiteOrigin } = require('../lib/same-origin');
const { getSite } = require('../lib/content');

const router = express.Router();

const PRAYER_LIST_LIMIT = 300;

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

	// Newly approved prayers show up within a minute.
	res.set('Cache-Control', 'public, max-age=30, stale-while-revalidate=60');
	return res.render('pages/prayer-space', {
		title: pageTitle('Prayer Space'),
		prayers,
		unavailable
	});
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

// ---- Team review -----------------------------------------------------------

const reviewLimiter = rateLimit({
	windowMs: 15 * 60 * 1000,
	max: 60,
	standardHeaders: true,
	legacyHeaders: false
});

function renderReview(res, status, context) {
	// The link carries a signed token: keep it out of caches and referrers.
	res.set('Cache-Control', 'no-store');
	res.set('Referrer-Policy', 'no-referrer');
	return res.status(status).render('pages/prayer-review', { title: pageTitle('Review a prayer'), ...context });
}

function readReview(source) {
	const id = typeof source?.id === 'string' ? source.id : '';
	const action = typeof source?.action === 'string' ? source.action : '';
	const token = typeof source?.t === 'string' ? source.t : '';
	const valid = Boolean(getAdminSecret()) && isPrayerId(id) && verifyReview(id, action, token);
	return { id, action, token, valid };
}

router.get('/prayer-space/review', reviewLimiter, async (req, res) => {
	const review = readReview(req.query);
	if (!review.valid) return renderReview(res, 404, { state: 'invalid' });

	try {
		const prayer = await getPrayerStore().get(review.id);
		if (!prayer) return renderReview(res, 404, { state: 'missing' });
		return renderReview(res, 200, { state: 'confirm', review, prayer: toView(prayer), status: prayer.status });
	} catch {
		return renderReview(res, 503, { state: 'unavailable' });
	}
});

router.post('/prayer-space/review', reviewLimiter, async (req, res) => {
	const review = readReview(req.body);
	if (!review.valid) return renderReview(res, 404, { state: 'invalid' });

	try {
		const store = getPrayerStore();
		const changed = await store.setStatus(review.id, review.action === 'approve' ? 'approved' : 'hidden');
		if (!changed) return renderReview(res, 404, { state: 'missing' });
		const prayer = await store.get(review.id);
		return renderReview(res, 200, { state: 'done', review, prayer: toView(prayer), status: prayer.status });
	} catch {
		return renderReview(res, 503, { state: 'unavailable' });
	}
});

module.exports = router;
