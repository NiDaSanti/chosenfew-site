const { Resend } = require('resend');

function createMailerError(code, message) {
	const error = new Error(message);
	error.code = code;
	return error;
}

function getMailerConfig() {
	const MAIL_API_KEY = process.env.MAIL_API_KEY;
	const MAIL_FROM = process.env.MAIL_FROM;
	const PRAYER_TO_EMAIL = process.env.PRAYER_TO_EMAIL;

	if (!MAIL_API_KEY || !MAIL_FROM || !PRAYER_TO_EMAIL) {
		throw createMailerError('MAILER_CONFIG_ERROR', 'Mailer configuration is incomplete.');
	}

	return { MAIL_API_KEY, MAIL_FROM, PRAYER_TO_EMAIL };
}

// The Prayer Space part of the team email: what will be shown publicly, and
// the links to approve or hide it. `prayerSpace` is null when the prayer could
// not be saved (the email still goes out).
function describePrayerSpace(prayerSpace) {
	if (prayerSpace === undefined) return '';
	if (!prayerSpace) {
		return '\n\n---\nPrayer Space: this request could not be saved for the Prayer Space, so it will not appear there.';
	}

	const shownAs = prayerSpace.displayName ? `with the name "${prayerSpace.displayName}"` : 'anonymously (no name)';
	const lines = [
		'',
		'',
		'---',
		`Prayer Space: after approval, the prayer below will be shown ${shownAs}. Emails, phone numbers and links are removed. Name, email and phone above are never shown.`,
		'',
		prayerSpace.publicText
	];

	if (prayerSpace.links) {
		lines.push('', `Approve (show in the Prayer Space): ${prayerSpace.links.approve}`, `Hide (keep it private): ${prayerSpace.links.hide}`);
	} else {
		lines.push('', 'Approval links are not set up yet (PRAYER_ADMIN_SECRET and SITE_URL), so this prayer stays private.');
	}

	return lines.join('\n');
}

async function sendPrayerEmail({ name, email, phone, message, contactOk, prayerSpace }) {
	const { MAIL_API_KEY, MAIL_FROM, PRAYER_TO_EMAIL } = getMailerConfig();
	const resend = new Resend(MAIL_API_KEY);
	const normalizedPhone = typeof phone === 'string' && phone.trim() ? phone.trim() : 'Not provided';
	const contactPermission = contactOk ? 'Yes' : 'No';

	try {
		const emailResponse = await resend.emails.send({
			from: MAIL_FROM,
			to: PRAYER_TO_EMAIL,
			subject: `Prayer Request from ${name}`,
			text: `You have received a new prayer request:\n\nName: ${name}\nEmail: ${email}\nPhone: ${normalizedPhone}\nOkay to contact requester: ${contactPermission}\n\nMessage:\n${message}${describePrayerSpace(prayerSpace)}`
		});

		// Resend reports API failures (bad key, unverified sender domain...) in
		// `error` rather than throwing, so check it explicitly. Otherwise a failed
		// send would show the visitor a success message and the request is lost.
		if (emailResponse?.error) {
			throw createMailerError('MAILER_PROVIDER_ERROR', 'Failed to send prayer request email.');
		}

		return { ok: true, id: emailResponse?.data?.id };
	} catch (error) {
		if (error?.code === 'MAILER_PROVIDER_ERROR') throw error;
		throw createMailerError('MAILER_PROVIDER_ERROR', 'Failed to send prayer request email.');
	}
}

module.exports = {
	sendPrayerEmail,
	describePrayerSpace
};
