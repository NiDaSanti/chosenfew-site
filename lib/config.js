const APP_ENVS = ['production', 'staging', 'development'];

function getMissing(keys, source) {
	return keys.filter((key) => {
		const value = source[key];
		return typeof value !== 'string' || value.trim() === '';
	});
}

// Which copy of the site this is. "production" is the live site on the real
// domain, "staging" the development copy on Render, "development" a laptop.
// NODE_ENV stays "production" on both Render services; APP_ENV tells them apart.
function getAppEnv(env = process.env) {
	const value = typeof env.APP_ENV === 'string' ? env.APP_ENV.trim().toLowerCase() : '';
	if (APP_ENVS.includes(value)) return value;
	return env.NODE_ENV === 'production' ? 'production' : 'development';
}

// Public address of the site, e.g. https://www.example.org (no trailing slash).
function getSiteUrl(env = process.env) {
	const value = typeof env.SITE_URL === 'string' ? env.SITE_URL.trim() : '';
	if (!value) return '';
	try {
		const url = new URL(value);
		if (url.protocol !== 'https:' && url.protocol !== 'http:') return '';
		return url.origin;
	} catch {
		return '';
	}
}

function validateRuntimeConfig(env = process.env) {
	const isProduction = env.NODE_ENV === 'production';
	const appEnv = getAppEnv(env);
	const requiredForMail = ['MAIL_API_KEY', 'MAIL_FROM', 'PRAYER_TO_EMAIL'];
	const missingProductionVars = getMissing(requiredForMail, env);

	// The site still starts without mail settings, so it can go live before
	// the email provider is ready; the prayer form then shows a friendly error.
	if (missingProductionVars.length > 0) {
		const log = isProduction ? console.error : console.warn;
		log(`Mail config not fully set (${missingProductionVars.join(', ')}). Prayer requests cannot be sent until these are configured.`);
	}

	if (appEnv === 'production' && isProduction && !getSiteUrl(env)) {
		console.warn('SITE_URL is not set. Canonical links and the sitemap need it, e.g. SITE_URL=https://www.example.org');
	}

	if (env.EVENTS_SOURCE === 'google-calendar') {
		const { CALENDAR_ENV_VARS } = require('./events-source');
		const hasFeed = CALENDAR_ENV_VARS.some(({ name }) => typeof env[name] === 'string' && env[name].trim());
		if (!hasFeed) {
			console.warn('EVENTS_SOURCE is google-calendar but no calendar URL is set. Events will come from data/events.json.');
		}
	}

	if (env.EVENTS_SOURCE === 'google-api') {
		const { API_CALENDAR_ENV_VARS } = require('./events-source');
		const hasId = API_CALENDAR_ENV_VARS.some(({ name }) => typeof env[name] === 'string' && env[name].trim());
		const hasKey = typeof env.GOOGLE_API_KEY === 'string' && env.GOOGLE_API_KEY.trim();
		if (!hasId || !hasKey) {
			console.warn('EVENTS_SOURCE is google-api but GOOGLE_API_KEY or GOOGLE_CALENDAR_ID is not set. Events will come from data/events.json.');
		}
	}

	// Prayer Space: without a database prayers vanish on restart; without the
	// secret the team email has no Approve / Hide links, so nothing is shown.
	if (appEnv === 'production' && !(typeof env.DATABASE_URL === 'string' && env.DATABASE_URL.trim())) {
		console.warn('DATABASE_URL is not set. Prayer Space prayers are kept in memory and cleared on restart.');
	}
	const adminSecret = typeof env.PRAYER_ADMIN_SECRET === 'string' ? env.PRAYER_ADMIN_SECRET.trim() : '';
	if (adminSecret.length < 16) {
		console.warn('PRAYER_ADMIN_SECRET is not set (16+ characters). Prayer emails will have no Approve / Hide links, so no prayers can be shown in the Prayer Space.');
	}

	return {
		isProduction,
		appEnv,
		missingProductionVars
	};
}

module.exports = {
	APP_ENVS,
	getAppEnv,
	getSiteUrl,
	validateRuntimeConfig
};
