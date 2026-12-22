#!/usr/bin/env node
// Check a Google Calendar feed before going live:
//   npm run events:check -- "https://calendar.google.com/calendar/ical/.../basic.ics"
// With no argument it uses the GOOGLE_CALENDAR_ICS_URL* variables from the environment.
require('../lib/load-env');
const { loadEventsFromGoogleCalendar, EVENT_TYPES, CALENDAR_ENV_VARS } = require('../lib/events-source');

async function main() {
  const env = { ...process.env };
  if (process.argv[2]) env.GOOGLE_CALENDAR_ICS_URL = process.argv[2];

  const configured = CALENDAR_ENV_VARS.filter(({ name }) => env[name]);
  if (configured.length === 0) {
    console.error('Give a calendar URL, or set GOOGLE_CALENDAR_ICS_URL (or a per-type URL).');
    process.exit(1);
  }
  console.log(`Reading ${configured.map(({ name }) => name).join(', ')}...`);

  const events = await loadEventsFromGoogleCalendar(env);
  const upcoming = events.filter((e) => Date.parse(e.endValue || e.dateValue) >= Date.now());
  console.log(`OK: ${events.length} events in range, ${upcoming.length} upcoming.\n`);

  for (const event of upcoming.slice(0, 15)) {
    const type = EVENT_TYPES[event.type] || 'No type (shows under All only)';
    console.log(`- ${event.date}\n  ${event.title}  [${type}]${event.location ? `\n  ${event.location}` : ''}`);
  }
}

main().catch((error) => {
  console.error(`Could not read the calendar: ${error.message}`);
  console.error('Check the address is the "Public address in iCal format" and the calendar is public.');
  process.exit(1);
});
