// robots.txt and sitemap.xml. Only the live site (APP_ENV=production) invites
// search engines; the development copy on Render asks them to stay away.
const express = require('express');
const { getMinistries, hasPublishedVideos } = require('../lib/content');

const router = express.Router();

function getStaticPaths() {
	const paths = ['/', '/about', '/events', '/gallery', '/prayer-space', '/give', '/contact', '/privacy'];
	if (hasPublishedVideos()) paths.splice(4, 0, '/watch');
	for (const ministry of getMinistries()) paths.push(`/ministries/${ministry.slug}`);
	return paths;
}

function escapeXml(value) {
	return value.replace(/[<>&'"]/g, (ch) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', "'": '&apos;', '"': '&quot;' }[ch]));
}

router.get('/robots.txt', (req, res) => {
	const { appEnv, siteUrl } = res.locals;
	res.type('text/plain').set('Cache-Control', 'public, max-age=3600');

	if (appEnv !== 'production') {
		return res.send('User-agent: *\nDisallow: /\n');
	}

	const lines = ['User-agent: *', 'Disallow: /prayer$', 'Disallow: /prayer-space/review', 'Disallow: /videos/', 'Allow: /'];
	if (siteUrl) lines.push('', `Sitemap: ${siteUrl}/sitemap.xml`);
	return res.send(`${lines.join('\n')}\n`);
});

router.get('/sitemap.xml', (req, res, next) => {
	const { appEnv, siteUrl } = res.locals;
	if (appEnv !== 'production' || !siteUrl) return next();

	const urls = getStaticPaths()
		.map((path) => `  <url><loc>${escapeXml(siteUrl + path)}</loc></url>`)
		.join('\n');

	res.type('application/xml').set('Cache-Control', 'public, max-age=3600');
	return res.send(`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`);
});

module.exports = router;
