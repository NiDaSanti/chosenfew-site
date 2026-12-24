//create a server using express
require('./lib/load-env');
const express = require('express');
const path = require('path');
const nunjucks = require('nunjucks');
const app = express();
const port = process.env.PORT || 3000;
const helmet = require('helmet');
const compression = require('compression');
const pagesRouter = require('./routes/pages');
const prayerRouter = require('./routes/prayer');
const prayerSpaceRouter = require('./routes/prayer-space');
const redirectsRouter = require('./routes/redirects');
const seoRouter = require('./routes/seo');
const { validateRuntimeConfig, getAppEnv, getSiteUrl } = require('./lib/config');
const { version } = require('./package.json');
const { getSite, getMinistries, hasPublishedVideos } = require('./lib/content');
const { srcset, sized } = require('./lib/images');
const { getEvents, startEventsAutoRefresh } = require('./lib/events-source');
const publicDir = path.join(__dirname, 'public');

const views = nunjucks.configure('views', {
  autoescape: true,
  express: app,
  noCache: process.env.NODE_ENV !== 'production'
});
views.addGlobal('srcset', srcset);
views.addGlobal('sized', sized);
views.addGlobal('structuredData', require('./lib/seo').structuredData);

app.set('view engine', 'njk');
app.set('views', path.join(__dirname, 'views'));
app.set('etag', 'strong');
app.disable('x-powered-by');

if (process.env.NODE_ENV === 'production') {
  app.set('trust proxy', Number.parseInt(process.env.TRUST_PROXY_HOPS || '1', 10));
}

// add healthz route
app.get('/healthz', (req, res) => {
  res.set('Cache-Control', 'no-store');
  res.status(200).send('ok');
})

if (process.env.NODE_ENV === 'production') {
  app.use((req, res, next) => {
    if (req.secure) {
      return next();
    }

    return res.redirect(308, `https://${req.get('host')}${req.originalUrl}`);
  });
}

//helmet as the first app middleware
app.use(helmet({
  // Send only the bare origin to other sites, and the real origin on our own
  // form posts ("no-referrer" made browsers send Origin: null, which the prayer
  // form's same-site check had to reject).
  referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
  // CSP aligned to brief: self scripts, youtube-nocookie frames, i.ytimg images.
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      scriptSrc: ["'self'"],
      styleSrc: ["'self'"],
      imgSrc: ["'self'", "https://i.ytimg.com"],
      frameSrc: ["https://www.youtube-nocookie.com"],
  frameAncestors: ["'self'"],
      connectSrc: ["'self'"],
  formAction: ["'self'"],
  baseUri: ["'self'"],
      fontSrc: ["'self'"],
      objectSrc: ["'none'"],
      // Force https only on the live server. On a local http://localhost copy
      // some browsers (Safari) would also upgrade the prayer form post to https,
      // which has nothing listening, so the request never reaches the server.
      ...(process.env.NODE_ENV === 'production'
        ? { upgradeInsecureRequests: [], blockAllMixedContent: [] }
        : { upgradeInsecureRequests: null })
    }
  }
}))

//add compression middleware
app.use(compression());

app.use((req, res, next) => {
  if (req.method === 'GET' && req.accepts('html') && req.path !== '/healthz') {
    res.set('Cache-Control', 'public, max-age=60, stale-while-revalidate=300');
  }

  return next();
});

// express.urlencoded extended to false
app.use(express.urlencoded({ extended: false, limit: '10kb' }));
app.use(express.json({ limit: '10kb' }));

app.use((req, res, next) => {
  const appEnv = getAppEnv();
  res.locals.appEnv = appEnv;
  res.locals.siteUrl = getSiteUrl();
  // Optional Google Search Console verification code (the content="..." value only).
  res.locals.googleSiteVerification = (process.env.GOOGLE_SITE_VERIFICATION || '').trim();
  // Used for link-card images when SITE_URL is not set (e.g. the development copy).
  res.locals.requestOrigin = `${req.protocol}://${req.get('host')}`;
  res.locals.appVersion = version;
  // Keep the development copy out of search results.
  if (appEnv !== 'production') res.set('X-Robots-Tag', 'noindex, nofollow');
  res.locals.site = getSite();
  res.locals.currentPath = req.path;
  res.locals.ministries = getMinistries();
  res.locals.hasVideos = hasPublishedVideos();
  return next();
});

// express.static(...)
app.use(express.static(publicDir, {
  etag: true,
  lastModified: true,
  maxAge: '7d',
  setHeaders: (res) => {
    // Files linked with ?v=… (CSS, JS) change name when they change, so
    // browsers can keep them for a year. Photos and icons keep a week.
    const versioned = Boolean(res.req && res.req.query && res.req.query.v);
    res.setHeader('Cache-Control', versioned ? 'public, max-age=31536000, immutable' : 'public, max-age=604800');
  }
}));

// mount route modules
app.use(seoRouter);
app.use(pagesRouter);
app.use(prayerRouter);
app.use(prayerSpaceRouter);
app.use(redirectsRouter);

app.use((req, res) => {
  if (req.get('HX-Request') === 'true') {
    return res.status(404).send('<p role="status" aria-live="polite">Page not found.</p>');
  }

  return res.status(404).render('pages/404', {
    title: 'Page Not Found | Chosen Few Outreach Ministries'
  });
});

app.use((err, req, res, next) => {
  if (res.headersSent) {
    return next(err);
  }

  const status = Number.isInteger(err?.status) ? err.status : 500;
  const code = err?.code || 'UNHANDLED_ERROR';
  const shouldShowStack = process.env.NODE_ENV !== 'production';

  console.error(`Request error (${code}) ${req.method} ${req.originalUrl}`);
  if (shouldShowStack && err?.stack) {
    console.error(err.stack);
  }

  if (req.get('HX-Request') === 'true') {
    return res.status(status).send('<p role="status" aria-live="polite">Something went wrong. Please try again.</p>');
  }

  return res.status(status).render('pages/500', {
    title: 'Server Error | Chosen Few Outreach Ministries'
  });
});

//start the server
if (require.main === module) {
  validateRuntimeConfig();

  const server = app.listen(port, () =>  {
    console.log(`Server is running on port ${port}. May God bless this application!`)
  });
  // Keep idle connections open longer than the load balancer in front of us,
  // so it never reuses a connection Node has just closed (avoids random 502s).
  server.keepAliveTimeout = 65 * 1000;
  server.headersTimeout = 66 * 1000;

  // Load Google Calendar events in the background so the first visitor
  // to /events does not wait for the calendar download.
  getEvents().catch(() => {});
  // With the Calendar API source, keep re-reading Google every minute or so.
  startEventsAutoRefresh();
}

module.exports = app;