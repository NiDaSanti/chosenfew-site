const test = require('node:test');
const assert = require('node:assert/strict');
const request = require('supertest');

// The private prayer form must never touch the Prayer Space, and posting to the
// Prayer Space must never send email. Record every email "sent".
const resend = require('resend');
const sent = [];
resend.Resend = class {
	constructor() {
		this.emails = {
			send: async (message) => {
				sent.push(message);
				return { data: { id: `msg_${sent.length}` }, error: null };
			}
		};
	}
};

process.env.MAIL_API_KEY = 'test-key';
process.env.MAIL_FROM = 'prayer@example.org';
process.env.PRAYER_TO_EMAIL = 'team@example.org';
delete process.env.DATABASE_URL;

const app = require('../server');
const { resetPrayerStoreForTests } = require('../lib/prayer-store');
const { redactContactDetails, toDisplayName, toPublicPrayerText } = require('../lib/prayer-space');

let store;
test.beforeEach(() => {
	store = resetPrayerStoreForTests();
	sent.length = 0;
});

// Posting allows 5 prayers per 15 minutes per visitor; this file posts 5.
function postToSpace(body) {
	return request(app).post('/prayer-space').set('Sec-Fetch-Site', 'same-origin').type('form').send(body);
}

test('contact details and links are removed from public prayer text', () => {
	const text = redactContactDetails('Email me at a.b@example.org or call +1 (562) 555-0199, site https://x.io/a and example.com, @someone. Psalm 23:1-6 in 2026.');
	assert.doesNotMatch(text, /example\.org|555|x\.io|example\.com|@someone/);
	assert.match(text, /Psalm 23:1-6 in 2026/);
	assert.equal(toPublicPrayerText('a'.repeat(1500)).length, 1000);
});

test('the optional name is a short name or nothing', () => {
	assert.equal(toDisplayName('  Maria  '), 'Maria');
	assert.equal(toDisplayName('maria@example.org'), '');
	assert.equal(toDisplayName('Call 5625550199'), '');
	assert.equal(toDisplayName(''), '');
});

test('a posted prayer is shown right away, with no email and no contact details', async () => {
	const res = await postToSpace({
		prayer: 'Please pray for my family. Call (562) 555-0199 or jordan@example.org, see www.example.com',
		displayName: 'Jo'
	});
	assert.equal(res.status, 303);
	assert.match(res.headers.location, /^\/prayer-space\?shared=1&new=[0-9a-f-]{36}#prayer-sky$/);
	assert.equal(sent.length, 0);

	const page = await request(app).get('/prayer-space?shared=1');
	assert.equal(page.status, 200);
	assert.equal(page.headers['cache-control'], 'no-cache');
	assert.match(page.text, /Your prayer is now a star/);
	assert.match(page.text, /Please pray for my family/);
	assert.match(page.text, />Jo</);
	assert.doesNotMatch(page.text, /555-0199|jordan@example\.org|www\.example\.com/);
	assert.match(page.text, /\/js\/prayer-space\.js/);
});

test('without a name the prayer is anonymous', async () => {
	await store.add({ text: 'Strength for this week', displayName: '' });
	const page = await request(app).get('/prayer-space');
	assert.match(page.text, /Strength for this week/);
	assert.match(page.text, /Anonymous/);
});

test('empty, contact-only, cross-site and honeypot posts save nothing', async () => {
	let res = await postToSpace({ prayer: '   ' });
	assert.equal(res.headers.location, '/prayer-space?error=validation#share-prayer');

	res = await postToSpace({ prayer: 'jordan@example.org 562-555-0199' });
	assert.equal(res.headers.location, '/prayer-space?error=validation#share-prayer');

	res = await request(app).post('/prayer-space').set('Sec-Fetch-Site', 'cross-site').type('form').send({ prayer: 'Hello' });
	assert.equal(res.headers.location, '/prayer-space?error=security#share-prayer');

	res = await postToSpace({ prayer: 'Buy now', website: 'spam.example' });
	assert.equal(res.headers.location, '/prayer-space?shared=1');

	assert.equal((await store.listApproved()).length, 0);
});

test('a private prayer request is emailed only, never added to the Prayer Space', async () => {
	const res = await request(app).post('/prayer').set('Sec-Fetch-Site', 'same-origin').type('form').send({
		name: 'Jordan Example',
		email: 'jordan@example.org',
		message: 'Private request'
	});
	assert.equal(res.status, 303);
	assert.equal(sent.length, 1);
	assert.doesNotMatch(sent[0].text, /Prayer Space|Approve/);
	assert.equal((await store.listApproved()).length, 0);

	const contact = await request(app).get('/contact');
	assert.match(contact.text, /never shared or stored on this website/);
	assert.doesNotMatch(contact.text, /name="displayName"/);
});

test('"I prayed for this" counts shown prayers only, from this site only', async () => {
	const id = await store.add({ text: 'Peace for my neighbor', displayName: '' });

	let res = await request(app).post(`/prayer-space/${id}/prayed`).set('Sec-Fetch-Site', 'same-origin');
	assert.equal(res.status, 200);
	assert.deepEqual(res.body, { count: 1 });

	res = await request(app).post(`/prayer-space/${id}/prayed`).set('Sec-Fetch-Site', 'cross-site');
	assert.equal(res.status, 403);

	await store.setStatus(id, 'hidden');
	res = await request(app).post(`/prayer-space/${id}/prayed`).set('Sec-Fetch-Site', 'same-origin');
	assert.equal(res.status, 404);

	res = await request(app).post('/prayer-space/not-an-id/prayed').set('Sec-Fetch-Site', 'same-origin');
	assert.equal(res.status, 404);
});

test('hidden prayers are not shown', async () => {
	const id = await store.add({ text: 'Take this one down', displayName: '' });
	await store.setStatus(id, 'hidden');
	const page = await request(app).get('/prayer-space');
	assert.doesNotMatch(page.text, /Take this one down/);
});

test('empty Prayer Space invites the first prayer, with the form', async () => {
	const res = await request(app).get('/prayer-space');
	assert.equal(res.status, 200);
	assert.match(res.text, /The first stars are on their way/);
	assert.match(res.text, /<form method="post" action="\/prayer-space">/);
	assert.match(res.text, /Everyone can read what you post here/);
	assert.match(res.text, /href="\/prayer-space"[^>]*>Prayer Space</);
});
