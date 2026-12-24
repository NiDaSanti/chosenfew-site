/**
 * routes/pages.js (implementation guide)
 *
 * Goal:
 * - Define all non-feature page GET routes in one router module.
 * - Keep this file focused on route wiring + render calls only.
 * - Do NOT put heavy data shaping logic here (keep that in lib/content.js later).
 *
 * Implementation contract (what to write):
 * 1) Import `express` and create `router`.
 * 2) Import any shared helpers you decide to use (later: lib/render.js for HX branching).
 * 3) Add page routes that render Nunjucks templates with a `title`.
 * 4) Export the router.
 *
 * Required routes to add now (GET):
 * - `/`                          -> render `pages/home`
 * - `/about`                     -> render `pages/about`
 * - `/give`                      -> render `pages/give`
 * - `/contact`                   -> render `pages/contact`
 * - `/privacy`                   -> render `pages/privacy`
 * - `/events`                    -> render `pages/events`
 * - `/watch`                     -> render `pages/watch`
 * - `/ministries/empowerment`    -> render `pages/ministry`
 * - `/ministries/reach`          -> render `pages/ministry`
 * - `/ministries/community-outreach` -> render `pages/ministry`
 *
 * Route render context minimum:
 * - `title`: Always include full ministry name in page title.
 *   Example pattern: "[Page Name] | Chosen Few Outreach Ministries"
 *
 * Ministry page pattern:
 * - Pass enough context to identify which ministry template variant to show
 *   (e.g., slug, display name, intro copy from data source).
 * - Keep copy placeholders explicit when facts are not confirmed.
 *
 * Accessibility checklist while wiring routes/templates:
 * - Each target template must have exactly one top-level <h1>.
 * - Links/buttons must be real semantic elements (no click-only divs).
 * - Contact/prayer form must keep label + input associations.
 *
 * Security/privacy notes relevant to this file:
 * - Do not read secrets in page routes.
 * - Do not log prayer request content here or elsewhere.
 *
 * Progressive enhancement notes:
 * - For now, render full pages.
 * - Later, `/watch` and `/events` should support fragment rendering via `HX-Request`
 *   using shared `lib/render.js` helper.
 *
 * Acceptance checks after you implement:
 * - GET /, /about, /give, /contact, /privacy, /events, /watch all return 200.
 * - Ministry routes return 200.
 * - Page titles use "Chosen Few Outreach Ministries" (never "Luke 10:2" as site name).
 *
 * Suggested incremental coding order:
 * A) Add imports + router + export.
 * B) Implement `/`, `/about`, `/give` first and verify.
 * C) Implement `/contact`, `/privacy` and verify.
 * D) Implement `/events`, `/watch`, ministry routes and verify.
 *
 * Mounting reminder (in server.js):
 * - app.use(<pagesRouter>) or app.use('/', <pagesRouter>)
 */

// Step A: Imports + router + export
const express = require('express');
const router  = express.Router();
const {
  getSite,
  getMinistryBySlug,
  getMinistries,
  getLeaders,
  getEvents,
  getEventsByPastFlag,
  getVideoById,
  getWatchResults,
  getVideoFilterOptions,
  getGallery,
  getGalleryPhotos
} = require('../lib/content');

// Photos shown on the Give page (srcs from data/gallery.json).
const GIVE_PHOTOS = [
  '/img/40-food-bags-ready.webp',
  '/img/28-donated-food-supplies.webp',
  '/img/34-cookout-crew.webp',
  '/img/37-clothing-tables-wide.webp'
];
const { renderPageOrPartial } = require('../lib/render');
const { EVENT_TYPES, resolveEventSource, getApiRefreshMs } = require('../lib/events-source');
const { toEventCard, buildIcs, eventKey } = require('../lib/event-view');

const EVENT_FILTERS = [
  { value: 'giveaway', label: 'Monthly Giveaways' },
  { value: 'community', label: 'Community Events' },
  { value: 'retreat', label: 'Retreats' }
];

const DEFAULT_SITE_NAME = 'Chosen Few Outreach Ministries';

// What the contact page says after a prayer request fails (?error=<code>),
// so visitors know whether to fix the form, wait, or email instead.
const PRAYER_ERRORS = {
  validation: 'Please fill in your name, a valid email address and your prayer request, then try again.',
  'rate-limit': 'You have sent several requests in a short time. Please wait about 15 minutes and try again, or email us at chosenfewoutreach@gmail.com.',
  security: "We couldn't verify your request. Please reload this page and try again.",
  service: "Prayer requests can't be sent right now. Please try again later, or email us at chosenfewoutreach@gmail.com."
};

function pageTitle(label) {
  const siteName = getSite().siteName || DEFAULT_SITE_NAME;
  return `${label} | ${siteName}`;
}

function isValidYouTubeId(id) {
  return typeof id === 'string' && /^[A-Za-z0-9_-]{6,20}$/.test(id);
}

// Step B: Implement `/`, `/about`, `/give` first and verify.
router.get('/', (req, res) => {
  res.render('pages/home', {
    ministries: getMinistries(),
    title: `${getSite().siteName || DEFAULT_SITE_NAME} | Long Beach Nonprofit Outreach`
  })
})

router.get('/about', (req, res) => {
  res.render('pages/about', {
    title: pageTitle('About'),
    ministries: getMinistries(),
    leaders: getLeaders()
  })
})

router.get('/give', (req, res) => {
  res.render('pages/give', {
    title: pageTitle('Give'),
    givePhotos: getGalleryPhotos(GIVE_PHOTOS)
  })
})

// Step C: Implement `/contact`, `/privacy` and verify.
router.get('/contact', (req, res) => {
  res.render('pages/contact', {
    title: pageTitle('Contact'),
    prayerStatus: req.query.sent || null,
    prayerError: req.query.error ? (PRAYER_ERRORS[req.query.error] || PRAYER_ERRORS.service) : null
  })
})

router.get('/privacy', (req, res) => {
  res.render('pages/privacy', {
    title: pageTitle('Privacy')
  })
})

// Step D: Implement `/events`, `/watch`, ministry routes and verify.
router.get('/events', async (req, res, next) => {
  try {
    const showPast = req.query.past === '1';
    const type = Object.hasOwn(EVENT_TYPES, req.query.type) ? req.query.type : '';
    const now = new Date();
    const events = (await getEventsByPastFlag(showPast, type)).map((event) => toEventCard(event, { now }));

    // Always check with the server, so a reload shows calendar changes at once.
    // The page and the list-only update share this URL, hence Vary.
    res.set('Cache-Control', 'no-cache');
    res.vary('HX-Request');

    return renderPageOrPartial(req, res, {
      pageTemplate: 'pages/events',
      partialTemplate: 'partials/event-list',
      context: {
        title: pageTitle('Events & Outings'),
        events,
        showPast,
        type,
        eventFilters: EVENT_FILTERS,
        eventTypeLabels: EVENT_TYPES,
        // With the Calendar API source the open page re-checks for changes.
        liveRefreshMs: resolveEventSource() === 'google-api' ? getApiRefreshMs() : 0
      }
    });
  } catch (error) {
    return next(error);
  }
})

// One event as an .ics file, so visitors can add it to any calendar app.
router.get('/events/:key.ics', async (req, res, next) => {
  try {
    const { key } = req.params;
    if (!/^[0-9a-f]{16}$/.test(key)) return next();

    const event = (await getEvents()).find((item) => eventKey(item) === key);
    if (!event) return next();

    res.set('Content-Type', 'text/calendar; charset=utf-8');
    res.set('Content-Disposition', 'attachment; filename="chosen-few-event.ics"');
    res.set('Cache-Control', 'no-cache');
    res.set('X-Robots-Tag', 'noindex');
    return res.send(buildIcs(event, { host: req.hostname }));
  } catch (error) {
    return next(error);
  }
});

router.get('/watch', (req, res) => {
  const series = typeof req.query.series === 'string' ? req.query.series : '';
  const speaker = typeof req.query.speaker === 'string' ? req.query.speaker : '';
  const page = req.query.page;
  const watch = getWatchResults({ series, speaker, page, pageSize: 12 });
  const options = getVideoFilterOptions();

  return renderPageOrPartial(req, res, {
    pageTemplate: 'pages/watch',
    partialTemplate: 'partials/video-list',
    context: {
      title: pageTitle('Watch'),
      videos: watch.items,
      filters: {
        series,
        speaker
      },
      filterOptions: options,
      pagination: {
        page: watch.page,
        totalPages: watch.totalPages,
        total: watch.total
      }
    }
  });
})

router.get('/gallery', (req, res) => {
  const category = typeof req.query.category === 'string' ? req.query.category : '';
  const gallery = getGallery({ category, page: req.query.page });

  res.render('pages/gallery', {
    title: pageTitle('Gallery'),
    gallery
  });
})

router.get('/videos/:id/player', (req, res) => {
  const { id } = req.params;

  if (!isValidYouTubeId(id)) {
    return res.status(404).send('Video not found.');
  }

  const video = getVideoById(id);
  if (!video) {
    return res.status(404).send('Video not found.');
  }

  return res.render('partials/video-player', { video });
})

router.get('/ministries/:slug', (req, res, next) => {
  const ministry = getMinistryBySlug(req.params.slug);
  if (!ministry) return next();

  res.render('pages/ministry', {
    title: pageTitle(ministry.name),
    ministry,
    ministrySlug: ministry.slug,
    ministryName: ministry.name,
    ministryIntro: ministry.description,
    ministryPhotos: getGalleryPhotos(ministry.photos)
  })
})

// Export the router  
module.exports = router;

