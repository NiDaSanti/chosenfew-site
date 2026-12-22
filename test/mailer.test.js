const test = require('node:test');
const assert = require('node:assert/strict');

// Replace the Resend client before lib/mailer.js loads it.
const resend = require('resend');
let nextResponse;
resend.Resend = class {
  constructor() {
    this.emails = { send: async () => nextResponse() };
  }
};

process.env.MAIL_API_KEY = 'test-key';
process.env.MAIL_FROM = 'prayer@example.org';
process.env.PRAYER_TO_EMAIL = 'team@example.org';

const { sendPrayerEmail } = require('../lib/mailer');
const request = { name: 'A', email: 'a@example.org', phone: '', message: 'Hello', contactOk: false };

test('a successful send returns the message id', async () => {
  nextResponse = async () => ({ data: { id: 'msg_123' }, error: null });
  const result = await sendPrayerEmail(request);
  assert.deepEqual(result, { ok: true, id: 'msg_123' });
});

test('an error returned by Resend is treated as a failure', async () => {
  nextResponse = async () => ({ data: null, error: { name: 'validation_error', message: 'Domain not verified' } });
  await assert.rejects(sendPrayerEmail(request), { code: 'MAILER_PROVIDER_ERROR' });
});

test('an error thrown by Resend is treated as a failure', async () => {
  nextResponse = async () => { throw new Error('network down'); };
  await assert.rejects(sendPrayerEmail(request), { code: 'MAILER_PROVIDER_ERROR' });
});
