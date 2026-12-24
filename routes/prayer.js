/**
 * routes/prayer.js (implementation guide)
 *
 * Goal:
 * - Implement secure prayer request submission.
 * - Progressive enhancement: works with and without JavaScript.
 *
 * What to implement:
 * 1) Create router with `express.Router()`.
 * 2) Add POST `/prayer` route (this file should export router; server mounts it).
 * 3) Add `express-rate-limit` for POST submissions.
 * 4) Validate input server-side (name/email/message required).
 * 5) Honeypot field check (e.g., hidden `website` must be empty).
 * 6) Call `lib/mailer.js` send function.
 * 7) Return:
 *    - fragment/partial response for htmx requests
 *    - redirect or full-page fallback for non-JS form submissions
 *
 * Security/privacy constraints:
 * - Name, email and phone go to the prayer team by email only; they are never stored.
 * - The prayer text is stored for the Prayer Space as "pending" (emails, phone
 *   numbers and links removed), with an optional first name the visitor chose
 *   to show. It only appears publicly after the team approves it.
 * - Never log prayer message body.
 * - Keep generic error messaging to users.
 *
 * Error handling plan:
 * - Validation errors -> 400 with helpful field guidance.
 * - Rate limit hit -> 429 with retry-friendly copy.
 * - Mail send failure -> safe error response (do not leak provider internals).
 *
 * Acceptance checks:
 * - Valid submit returns success response.
 * - Missing required fields return error response.
 * - Honeypot-filled submit is discarded safely.
 * - Repeated submit burst triggers rate limit.
 */

// Suggested incremental coding order:
// A) Add imports + router + export.
const express = require('express');
const { rateLimit } = require('express-rate-limit');
const { sendPrayerEmail } = require('../lib/mailer');
const { hasCrossSiteOrigin } = require('../lib/same-origin');
const { getAppEnv, getSiteUrl } = require('../lib/config');
const { getPrayerStore } = require('../lib/prayer-store');
const { toPublicPrayerText, toDisplayName, buildReviewLinks, DISPLAY_NAME_MAX } = require('../lib/prayer-space');

const router = express.Router();

const SUCCESS_MESSAGE = "Thank you. Your request has been received, and we're praying with you. Once our team has read it, your prayer will join the stars in our Prayer Space.";

const MAX_NAME_LENGTH = 120;
const MAX_EMAIL_LENGTH = 254;
const MAX_PHONE_LENGTH = 30;
const MAX_MESSAGE_LENGTH = 2500;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function normalizeText(value) {
  return typeof value === 'string' ? value.trim() : '';
}

function sanitizeSingleLine(value) {
  return normalizeText(value).replace(/[\r\n]/g, ' ');
}

function isHxRequest(req) {
  return req.get('HX-Request') === 'true';
}

function renderSuccess(req, res, message) {
  if (isHxRequest(req)) {
    return res.status(200).render('partials/prayer-result', {
      kind: 'success',
      message
    });
  }

  return res.redirect(303, '/contact?sent=1');
}

function renderError(req, res, statusCode, message, redirectCode) {
  if (isHxRequest(req)) {
    return res.status(statusCode).render('partials/prayer-result', {
      kind: 'error',
      message
    });
  }

  return res.redirect(303, `/contact?error=${redirectCode}`);
}

// Address used in the approve/hide links. The live site always uses SITE_URL,
// so a forged Host header can never point the links somewhere else.
function reviewBaseUrl(req) {
  const siteUrl = getSiteUrl();
  if (siteUrl) return siteUrl;
  return getAppEnv() === 'production' ? '' : `${req.protocol}://${req.get('host')}`;
}

// Save the prayer for the Prayer Space (pending review). If the database is
// unavailable the request still goes to the team by email.
async function savePendingPrayer(req, message, rawDisplayName) {
  const publicText = toPublicPrayerText(message);
  const displayName = toDisplayName(rawDisplayName);
  try {
    const id = await getPrayerStore().add({ text: publicText, displayName });
    return { id, publicText, displayName, links: buildReviewLinks(id, reviewBaseUrl(req)) };
  } catch (error) {
    console.error(`Prayer Space save failed (${error?.code || 'UNKNOWN'}).`);
    return null;
  }
}

// B) Add POST `/prayer` route with rate limiting.
const prayerLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 5, // limit each IP to 5 requests per window
  handler: (req, res) => {
    return renderError(
      req,
      res,
      429,
      'Too many prayer requests from this IP, please try again later.',
      'rate-limit'
    );
  },
  standardHeaders: true, // Return rate limit info in the `RateLimit-*` headers
  legacyHeaders: false, // Disable the `X-RateLimit-*` headers
});

router.post('/prayer', prayerLimiter, async (req, res) => {
  if (hasCrossSiteOrigin(req)) {
    return renderError(req, res, 403, 'Invalid request origin.', 'security');
  }

  const name = sanitizeSingleLine(req.body?.name);
  const email = sanitizeSingleLine(req.body?.email).toLowerCase();
  const phone = sanitizeSingleLine(req.body?.phone);
  const message = normalizeText(req.body?.message);
  const contactOk = req.body?.contactOk === 'yes';
  const website = normalizeText(req.body?.website);
  const displayName = sanitizeSingleLine(req.body?.displayName);

  if (!name || !email || !message) {
    return renderError(req, res, 400, 'Please complete all required fields.', 'validation');
  }

  if (
    name.length > MAX_NAME_LENGTH ||
    email.length > MAX_EMAIL_LENGTH ||
    phone.length > MAX_PHONE_LENGTH ||
    displayName.length > DISPLAY_NAME_MAX ||
    message.length > MAX_MESSAGE_LENGTH
  ) {
    return renderError(req, res, 400, 'Please shorten your submission and try again.', 'validation');
  }

  if (!EMAIL_PATTERN.test(email)) {
    return renderError(req, res, 400, 'Please enter a valid email address.', 'validation');
  }

  if (website) {
    return renderSuccess(req, res, SUCCESS_MESSAGE);
  }

  const prayerSpace = await savePendingPrayer(req, message, displayName);

  try {
    await sendPrayerEmail({ name, email, phone, message, contactOk, prayerSpace });

    return renderSuccess(req, res, SUCCESS_MESSAGE);
  } catch (error) {
    // The team never saw it, so it can't be reviewed: remove it, and the
    // visitor can send it again without leaving a duplicate behind.
    if (prayerSpace) await getPrayerStore().remove(prayerSpace.id).catch(() => {});

    const errorCode = error?.code || 'UNKNOWN_PRAYER_ERROR';
    console.error(`Prayer submission failed (${errorCode}).`);

    if (errorCode === 'MAILER_CONFIG_ERROR') {
      return renderError(req, res, 503, 'Service is temporarily unavailable. Please try again soon.', 'service');
    }

    return renderError(req, res, 500, 'An error occurred while sending your prayer request. Please try again later.', 'service');
  }
});


module.exports = router;
