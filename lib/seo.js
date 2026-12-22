// Structured data (schema.org JSON-LD) for search engines.
// Only facts the site already states are used here: name, phone, email,
// address, nonprofit status and the communities served.
const DEFAULT_NAME = 'Chosen Few Outreach Ministries';

const ORG_FACTS = {
	description:
		'A 501(c)(3) nonprofit in Long Beach, CA offering reentry support, second-chance housing, mentorship for men, and food and clothing outreach.',
	telephone: '+1-562-613-7901',
	email: 'chosenfewoutreach@gmail.com',
	address: {
		'@type': 'PostalAddress',
		streetAddress: '5200 Atlantic Avenue',
		addressLocality: 'Long Beach',
		addressRegion: 'CA',
		addressCountry: 'US'
	},
	areaServed: ['Long Beach', 'San Pedro', 'Wilmington', 'Lomita'].map((name) => ({ '@type': 'City', name }))
};

function organization({ site = {}, baseUrl = '' } = {}) {
	const social = site.social || {};
	const sameAs = [social.facebook, social.instagram, social.youtube].filter(
		(url) => typeof url === 'string' && /^https:\/\//.test(url)
	);

	const org = {
		'@type': 'NGO',
		'@id': `${baseUrl}/#organization`,
		name: site.siteName || DEFAULT_NAME,
		alternateName: 'Chosen Few',
		url: `${baseUrl}/`,
		logo: `${baseUrl}/img/ui/icon-512.png`,
		image: `${baseUrl}/img/share/home.jpg`,
		nonprofitStatus: 'Nonprofit501c3',
		...ORG_FACTS
	};
	if (sameAs.length) org.sameAs = sameAs;
	return org;
}

function website({ site = {}, baseUrl = '' } = {}) {
	return {
		'@type': 'WebSite',
		'@id': `${baseUrl}/#website`,
		name: site.siteName || DEFAULT_NAME,
		url: `${baseUrl}/`,
		publisher: { '@id': `${baseUrl}/#organization` },
		inLanguage: 'en-US'
	};
}

function breadcrumbs(items, baseUrl = '') {
	return {
		'@type': 'BreadcrumbList',
		itemListElement: items.map((item, index) => ({
			'@type': 'ListItem',
			position: index + 1,
			name: item.name,
			item: `${baseUrl}${item.path}`
		}))
	};
}

// Upcoming events with a date and a place (Google needs both).
function events(list, baseUrl = '') {
	return (Array.isArray(list) ? list : [])
		.filter((event) => event && event.dateValue && event.location && event.title)
		.slice(0, 20)
		.map((event) => {
			const item = {
				'@type': 'Event',
				name: event.title,
				startDate: event.dateValue,
				eventStatus: 'https://schema.org/EventScheduled',
				eventAttendanceMode: 'https://schema.org/OfflineEventAttendanceMode',
				location: { '@type': 'Place', name: event.location, address: event.location },
				organizer: { '@id': `${baseUrl}/#organization` }
			};
			if (event.endValue) item.endDate = event.endValue;
			if (event.description) item.description = event.description.slice(0, 500);
			if (event.url) item.url = event.url;
			return item;
		});
}

// One <script type="application/ld+json"> body. "<" is escaped so text from
// data files or calendars can never close the script tag.
function toJsonLd(nodes) {
	const graph = (Array.isArray(nodes) ? nodes : [nodes]).flat().filter(Boolean);
	return JSON.stringify({ '@context': 'https://schema.org', '@graph': graph })
		.replace(/</g, '\\u003c')
		.replace(/\u2028/g, '\\u2028')
		.replace(/\u2029/g, '\\u2029');
}

// Everything for one page, called from layout.njk.
// crumbs: [{ name, path }] after Home; events: upcoming events on /events.
function structuredData({ site, baseUrl = '', currentPath = '/', crumbs, events: eventList } = {}) {
	const nodes = [organization({ site, baseUrl })];
	if (currentPath === '/') nodes.push(website({ site, baseUrl }));
	if (Array.isArray(crumbs) && crumbs.length) {
		nodes.push(breadcrumbs([{ name: 'Home', path: '/' }, ...crumbs], baseUrl));
	}
	nodes.push(events(eventList, baseUrl));
	return toJsonLd(nodes);
}

module.exports = { organization, website, breadcrumbs, events, toJsonLd, structuredData };
