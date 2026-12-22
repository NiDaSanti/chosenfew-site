/**
 * routes/redirects.js (implementation guide)
 *
 * Goal:
 * - Centralize all legacy URL redirects (301) from old GoDaddy-era paths.
 * - Keep this file redirect-only (no page rendering logic).
 *
 * What to implement:
 * 1) Import `express` and create `router`.
 * 2) Add GET handlers that call `res.redirect(301, <newPath>)`.
 * 3) Export router.
 *
 * Required mappings:
 * - /calendar -> /events
 * - /giving -> /give
 * - /empowerment -> /ministries/empowerment
 * - /reach -> /ministries/reach
 * - /community-outreach -> /ministries/community-outreach
 * - /leadership -> /about
 * - /privacy-policy -> /privacy
 * - /terms-and-conditions -> /privacy (or intentionally remove, but be explicit)
 *
 * Notes:
 * - Use 301 (permanent) for SEO continuity.
 * - Keep route strings exact and lowercase.
 *
 * Acceptance checks:
 * - Hitting each legacy URL returns 301 with `Location` header to new path.
 * - No redirect loops.
 */

// Suggested incremental coding order:
// A) Add imports + router + export.
// B) Implement each redirect route and verify.

const express = require('express');
const router = express.Router();

// Redirect mappings
router.get('/calendar', (req, res) => {
  res.redirect(301, '/events');
});
router.get('/giving', (req, res) => {
  res.redirect(301, '/give');
});
router.get('/empowerment', (req, res) => {
  res.redirect(301, '/watch');
});
router.get('/reach', (req, res) => {
  res.redirect(301, '/watch');
});
router.get('/community-outreach', (req, res) => {
  res.redirect(301, '/ministries/community-impact');
});
// Ministries retired in the 2026 restructure: the teaching series live on Watch,
// and community outreach is now Community Impact Events.
router.get(['/ministries/empowerment', '/ministries/reach'], (req, res) => {
  res.redirect(301, '/watch');
});
router.get('/ministries/community-outreach', (req, res) => {
  res.redirect(301, '/ministries/community-impact');
});
router.get('/leadership', (req, res) => {
  res.redirect(301, '/about');
});
router.get('/privacy-policy', (req, res) => {
  res.redirect(301, '/privacy');
});
router.get('/terms-and-conditions', (req, res) => {
  res.redirect(301, '/privacy');
});

module.exports = router;