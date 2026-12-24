// Prayer Space helpers: what may be shown publicly. Prayers posted to the
// Prayer Space are public at once, so contact details are removed first.

const PUBLIC_TEXT_MAX = 1000;
const DISPLAY_NAME_MAX = 40;
const REMOVED = '[removed]';

// Contact details and links typed into a prayer are never shown publicly.
const EMAIL_RE = /[^\s@<>()]+@[^\s@<>()]+\.[a-z]{2,}/gi;
const URL_RE = /\b(?:https?:\/\/|www\.)\S+/gi;
const DOMAIN_RE = /\b[a-z0-9-]+(?:\.[a-z0-9-]+)*\.(?:com|net|org|io|co|us|info|biz|me|app|ly|gg|tv)\b(?:\/\S*)?/gi;
const HANDLE_RE = /(^|\s)@[a-z0-9_.]{2,}/gi;
// Seven or more digits, allowing spaces, dots, dashes, brackets and a leading +.
const PHONE_RE = /\+?\d[\d\s().-]{5,}\d/g;

function countDigits(value) {
	return (value.match(/\d/g) || []).length;
}

function redactContactDetails(value) {
	return String(value || '')
		.replace(EMAIL_RE, REMOVED)
		.replace(URL_RE, REMOVED)
		.replace(DOMAIN_RE, REMOVED)
		.replace(HANDLE_RE, (match, lead) => `${lead}${REMOVED}`)
		.replace(PHONE_RE, (match) => (countDigits(match) >= 7 ? REMOVED : match));
}

function toPublicPrayerText(message) {
	const text = redactContactDetails(message)
		.replace(/\r\n?/g, '\n')
		.replace(/\n{3,}/g, '\n\n')
		.trim();
	if (text.length <= PUBLIC_TEXT_MAX) return text;
	return `${text.slice(0, PUBLIC_TEXT_MAX - 1).trimEnd()}…`;
}

// A first name, or nothing. Anything that looks like contact details is dropped.
function toDisplayName(value) {
	const name = String(value || '').replace(/[\r\n\t]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, DISPLAY_NAME_MAX);
	if (!name) return '';
	if (redactContactDetails(name) !== name || /\d{3,}/.test(name)) return '';
	return name;
}

module.exports = {
	PUBLIC_TEXT_MAX,
	DISPLAY_NAME_MAX,
	redactContactDetails,
	toPublicPrayerText,
	toDisplayName
};
