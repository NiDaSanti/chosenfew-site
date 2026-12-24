const test = require('node:test');
const assert = require('node:assert/strict');
const request = require('supertest');

// Replace the Resend client before lib/mailer.js loads it, and keep every
// email this file "sends".
const resend = require('resend');
const sent = [];
let failNextSend = false;
resend.Resend = class {
	constructor() {
		this.emails = {
			send: async (message) => {
				if (failNextSend) {
					failNextSend = false;
					return { data: null, error: { message: 'down' } };
				}
				sent.push(message);
				return { data: { id: `msg_${sent.length}` }, error: null };
			}
		};
	}
};

process.env.MAIL_API_KEY = 'test-key';
process.env.MAIL_FROM = 'prayer@example.org';
process.env.PRAYER_TO_EMAIL = 'team@example.org';
process.env.PRAYER_ADMIN_SECRET = 'test-secret-that-is-long-enough';
delete process.env.DATABASE_URL;

const app = require('../server');
const { resetPrayerStoreForTests } = require('../lib/prayer-store');
const { redactContactDetails, toDisplayName, toPublicPrayerText, signReview, verifyReview } = require('../lib/prayer-space');

let store;
test.beforeEach(() => {
	store = resetPrayerStoreForTests();
	sent.length = 0;
});

const form = {
	name: 'Jordan Example',
	email: 'jordan@example.org',
	phone: '562-555-0100',
	message: 'Please pray for my family. Call me at (562) 555-0199 or write to jordan@example.org, see www.example.com',
	displayName: 'Jo'
};

// The form allows 5 requests per 15 minutes per visitor; this file sends 5.
function postPrayer(body) {
	return request(app).post('/prayer').set('Sec-Fetch-Site', 'same-origin').type('form').send(body);
}

function linkFrom(text, label) {
	const match = text.match(new RegExp(`${label}[^:]*: (\\S+)`));
	return match && new URL(match[1]);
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

test('review tokens only match their own prayer and action', () => {
	const secret = 'another-test-secret-0123456789';
	const token = signReview('id-1', 'approve', secret);
	assert.equal(verifyReview('id-1', 'approve', token, secret), true);
	assert.equal(verifyReview('id-1', 'hide', token, secret), false);
	assert.equal(verifyReview('id-2', 'approve', token, secret), false);
	assert.equal(verifyReview('id-1', 'approve', `${token}x`, secret), false);
	assert.equal(verifyReview('id-1', 'delete', token, secret), false);
});

test('a prayer request is emailed to the team and saved as pending, without contact details', async () => {
	const res = await postPrayer(form);
	assert.equal(res.status, 303);

	assert.equal(sent.length, 1);
	const email = sent[0].text;
	assert.match(email, /Jordan Example/);
	assert.match(email, /jordan@example\.org/);
	assert.match(email, /shown with the name "Jo"/);
	assert.ok(linkFrom(email, 'Approve'));
	assert.ok(linkFrom(email, 'Hide'));

	// Pending prayers are not shown.
	assert.equal((await store.listApproved()).length, 0);
	const page = await request(app).get('/prayer-space');
	assert.equal(page.status, 200);
	assert.doesNotMatch(page.text, /Please pray for my family/);
});

test('approving from the email link shows the prayer; the link alone changes nothing', async () => {
	await postPrayer(form);
	const approve = linkFrom(sent[0].text, 'Approve');

	const confirm = await request(app).get(`${approve.pathname}${approve.search}`);
	assert.equal(confirm.status, 200);
	assert.match(confirm.text, /Show this prayer\?/);
	assert.match(confirm.text, /noindex/);
	assert.equal(confirm.headers['cache-control'], 'no-store');
	assert.equal((await store.listApproved()).length, 0);

	const params = Object.fromEntries(approve.searchParams);
	const done = await request(app).post('/prayer-space/review').type('form').send(params);
	assert.equal(done.status, 200);
	assert.match(done.text, /in the Prayer Space/);

	const page = await request(app).get('/prayer-space');
	assert.match(page.text, /Please pray for my family/);
	assert.match(page.text, />Jo</);
	assert.doesNotMatch(page.text, /Jordan Example|jordan@example\.org|555-0199|562-555-0100|www\.example\.com/);
	assert.match(page.text, /\/js\/prayer-space\.js/);

	// Hide it again with the other link.
	const hide = linkFrom(sent[0].text, 'Hide');
	await request(app).post('/prayer-space/review').type('form').send(Object.fromEntries(hide.searchParams));
	assert.equal((await store.listApproved()).length, 0);
});

test('a changed or missing review token is refused', async () => {
	await postPrayer(form);
	const approve = linkFrom(sent[0].text, 'Approve');
	const params = Object.fromEntries(approve.searchParams);

	const forged = await request(app).post('/prayer-space/review').type('form').send({ ...params, action: 'hide' });
	assert.equal(forged.status, 404);
	const missing = await request(app).get('/prayer-space/review');
	assert.equal(missing.status, 404);
	assert.equal((await store.listApproved()).length, 0);
});

test('without a name the prayer is anonymous', async () => {
	await postPrayer({ ...form, displayName: '' });
	assert.match(sent[0].text, /anonymously/);
	const id = linkFrom(sent[0].text, 'Approve').searchParams.get('id');
	await store.setStatus(id, 'approved');
	const page = await request(app).get('/prayer-space');
	assert.match(page.text, /Anonymous/);
});

test('if the email fails the saved prayer is removed', async () => {
	failNextSend = true;
	const res = await postPrayer(form);
	assert.equal(res.headers.location, '/contact?error=service');
	const id = await store.add({ text: 'probe', displayName: '' });
	// Only the probe is left.
	assert.ok(await store.get(id));
	assert.equal((await store.listApproved()).length, 0);
});

test('"I prayed for this" counts approved prayers only, from this site only', async () => {
	const id = await store.add({ text: 'Strength for this week', displayName: '' });

	let res = await request(app).post(`/prayer-space/${id}/prayed`).set('Sec-Fetch-Site', 'same-origin');
	assert.equal(res.status, 404);

	await store.setStatus(id, 'approved');
	res = await request(app).post(`/prayer-space/${id}/prayed`).set('Sec-Fetch-Site', 'same-origin');
	assert.equal(res.status, 200);
	assert.deepEqual(res.body, { count: 1 });

	res = await request(app).post(`/prayer-space/${id}/prayed`).set('Sec-Fetch-Site', 'cross-site');
	assert.equal(res.status, 403);

	res = await request(app).post('/prayer-space/not-an-id/prayed').set('Sec-Fetch-Site', 'same-origin');
	assert.equal(res.status, 404);
});

test('empty Prayer Space invites the first prayer', async () => {
	const res = await request(app).get('/prayer-space');
	assert.equal(res.status, 200);
	assert.match(res.text, /The first stars are on their way/);
	assert.match(res.text, /href="\/prayer-space"[^>]*>Prayer Space</);
});
