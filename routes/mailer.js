/**
 * routes/mailer.js (implementation guide)
 *
 * Purpose:
 * - Provide one reusable function to send prayer request emails.
 * - Keep provider-specific logic here, not in route handlers.
 *
 * Important architecture note:
 * - Your prayer route currently imports from `../lib/mailer`.
 * - Choose ONE location for mailer logic and keep imports consistent:
 *   A) move implementation to `lib/mailer.js` (recommended), OR
 *   B) change prayer route import to this file.
 *
 * What to implement:
 * 1) Import `Resend` from `resend` package.
 * 2) Read env vars:
 *    - MAIL_API_KEY
 *    - MAIL_FROM
 *    - PRAYER_TO_EMAIL
 * 3) Validate env vars at module init or first send:
 *    - if any are missing, throw a clear internal error.
 * 4) Export async function `sendPrayerEmail(payload)`.
 *
 * Function contract (recommended):
 * - Input `payload` fields:
 *   - name (string)
 *   - email (string)
 *   - message (string)
 * - Output shape:
 *   - success: `{ ok: true, id?: string }`
 *   - failure: throw Error with sanitized message
 *
 * Email content guidance:
 * - Subject includes ministry name and request type.
 * - Body includes name/email/message.
 * - Keep formatting simple text or minimal HTML.
 *
 * Security/privacy constraints:
 * - Never hardcode API keys.
 * - Never log full prayer message content.
 * - Never return provider stack traces to user-facing responses.
 * - Keep all secrets in environment variables only.
 *
 * Reliability guidance:
 * - Optionally set a timeout around provider call.
 * - Return deterministic errors for route handling.
 * - Avoid retry loops that could send duplicate emails.
 *
 * Acceptance checks:
 * - With valid env vars, function sends and returns success.
 * - Missing env vars produce clear internal error.
 * - Provider failure is caught and re-thrown as sanitized error.
 */

// Suggested incremental coding order:
// A) Add imports + env var reads + validation.
// B) Initialize Resend client.
// C) Implement `sendPrayerEmail(payload)` function.
// D) Export the function.

const { Resend } = require('resend');

const MAIL_API_KEY = process.env.MAIL_API_KEY;
const MAIL_FROM = process.env.MAIL_FROM;
const PRAYER_TO_EMAIL = process.env.PRAYER_TO_EMAIL;

if (!MAIL_API_KEY || !MAIL_FROM || !PRAYER_TO_EMAIL) {
  throw new Error('Missing required mailer environment variables.');
}

const resend = new Resend(MAIL_API_KEY);

async function sendPrayerEmail({ name, emial, message }) {
  try {
    const emailResponse = await resend.emails.send({
      from: MAIL_FROM,
      to: PRAYER_TO_EMAIL,
      subject: `Prayer Request from ${name}`,
      text: `You have received a new prayer request:\n\nName: ${name}\nEmail: ${email}\nMessage:\n${message}`,
    });

    return { ok: true, id: emailResponse.id };
  } catch (error) {
    throw new Error('Failed to send prayer request email. Please try again later.');
  }
}

module.exports = { sendPrayerEmail };


