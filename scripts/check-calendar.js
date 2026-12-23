#!/usr/bin/env node
// Check the calendar setup before going live. Read-only: it only downloads events.
//   npm run events:check                     uses the settings in .env / the environment
//   npm run events:check -- "<iCal address>" checks one public iCal address
// With EVENTS_SOURCE=google-api (or GOOGLE_API_KEY + GOOGLE_CALENDAR_ID set and no
// address given) it reads through the Google Calendar API instead.
require('../lib/load-env');
const {
  loadEventsFromGoogleCalendar,
  loadEventsFromGoogleApi,
  EVENT_TYPES,
  CALENDAR_ENV_VARS,
  API_CALENDAR_ENV_VARS
} = require('../lib/events-source');

const env = { ...process.env };
if (process.argv[2]) env.GOOGLE_CALENDAR_ICS_URL = process.argv[2];

const useApi = !process.argv[2] && (
  env.EVENTS_SOURCE === 'google-api' ||
  (env.EVENTS_SOURCE !== 'google-calendar' && env.GOOGLE_API_KEY && API_CALENDAR_ENV_VARS.some(({ name }) => env[name]))
);

async function main() {
  const vars = useApi ? API_CALENDAR_ENV_VARS : CALENDAR_ENV_VARS;
  const configured = vars.filter(({ name }) => env[name]);
  if (configured.length === 0) {
    console.error(useApi
      ? 'Set GOOGLE_CALENDAR_ID (or a per-type ID) and GOOGLE_API_KEY.'
      : 'Give a calendar URL, or set GOOGLE_CALENDAR_ICS_URL (or a per-type URL).');
    process.exit(1);
  }
  console.log(`Reading ${configured.map(({ name }) => name).join(', ')} via ${useApi ? 'the Google Calendar API' : 'the public iCal address'}...`);

  const events = useApi ? await loadEventsFromGoogleApi(env) : await loadEventsFromGoogleCalendar(env);
  const upcoming = events.filter((e) => Date.parse(e.endValue || e.dateValue) >= Date.now());
  console.log(`OK: ${events.length} events in range, ${upcoming.length} upcoming.\n`);

  for (const event of upcoming.slice(0, 15)) {
    const type = EVENT_TYPES[event.type] || 'No type (shows under All only)';
    console.log(`- ${event.date}\n  ${event.title}  [${type}]${event.location ? `\n  ${event.location}` : ''}`);
  }

  // Every event reading "Busy" with no details means Google is only sharing
  // free/busy times.
  if (events.length && events.every((e) => e.title === 'Busy' && !e.location && !e.description)) {
    console.log('\nNote: Google is only sharing "Busy" times. In the calendar\'s Settings and sharing,');
    console.log('set "Make available to public" to "See all event details".');
  }
}

main().catch((error) => {
  console.error(`Could not read the calendar: ${error.message}`);
  console.error(useApi
    ? 'Check the API key (Calendar API enabled, key not restricted to other APIs) and that the calendar is public.'
    : 'Check the address is the "Public address in iCal format" and the calendar is public.');
  process.exit(1);
});
