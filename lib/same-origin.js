// True when a form post or fetch came from another website.
function hasCrossSiteOrigin(req) {
	// Modern browsers say directly whether the request was made from this site.
	const fetchSite = req.get('sec-fetch-site');
	if (fetchSite) return fetchSite !== 'same-origin' && fetchSite !== 'none';

	// Older browsers: compare the Origin header with this host. A "null" origin
	// can't be checked, so it is refused.
	const origin = req.get('origin');
	if (!origin) return false;

	try {
		const originHost = new URL(origin).host;
		return originHost !== req.get('host');
	} catch {
		return true;
	}
}

module.exports = { hasCrossSiteOrigin };
