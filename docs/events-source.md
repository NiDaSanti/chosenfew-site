# Events from Google Calendar

The Events & Outings page can read events from Google Calendar, so staff can
add, change or cancel an event in Google and the website updates by itself
(within about 15 minutes). Nobody has to edit code.

## When you have the credentials

1. **On your computer:** copy `.env.example` to `.env`. Set
   `EVENTS_SOURCE=google-calendar` and paste the calendar address(es) into the
   `GOOGLE_CALENDAR_ICS_URL…` lines.
2. Run `npm run events:check` to confirm the events and their types are read.
3. Restart the site (`npm run dev`) and open `/events`.
4. **On the host:** add the same names and values in its environment
   settings, then redeploy.

To switch back, set `EVENTS_SOURCE=json`.

## Sources

The site supports two sources. The page looks the same with either one.

| `EVENTS_SOURCE` | Where events come from |
| --- | --- |
| `json` (default) | `data/events.json`, edited by a developer |
| `google-calendar` | One or more public Google Calendars |

## Part 1: Staff setup in Google Calendar

### Step 1: Create a calendar just for the website

1. In Google Calendar, choose **Other calendars → + → Create new calendar**.
2. Name it, for example, **Chosen Few – Public Events**.
3. Set the time zone to **(GMT-08:00) Pacific Time – Los Angeles**.
4. Don't use a personal calendar. Everything on this calendar becomes public.
5. Under **Share with specific people**, give "Make changes to events" only to
   staff who should post events.

### Step 2: Choose how events get their type

The page has three filters: **Monthly Giveaways**, **Community Events** and
**Retreats**. Google Calendar has no category field, so choose one of these:

**Option A: one calendar, with a type line (simplest).**
Put a line like this in the event's description:

```
Type: Giveaway
```

These all work: `Giveaway`, `Monthly Giveaway`, `Community`, `Community Event`,
`Outing`, `Retreat` (singular or plural, any capitalization). The website
removes the line before it shows the description.

**Option B: one calendar per type.**
Create three calendars (for example "Chosen Few – Giveaways", "– Community
Events" and "– Retreats"). Each event gets its type from the calendar it's
on. Nobody has to remember the type line, and each calendar can have its own
colour in Google.

You can mix the two. A type line in a description overrides the calendar's
type. An event with no type still shows under **All**.

### Step 3: Make the calendar public and copy its address

For each calendar, open **Settings and sharing**:

1. Under **Access permissions for events**, tick **Make available to public**
   and choose **See all event details**.
2. Under **Integrate calendar**, copy **Public address in iCal format**. It
   ends in `/public/basic.ics`.
3. Send that address to whoever runs the website hosting.

Don't use the "Secret address in iCal format". It would work, but it isn't
meant to be shared, and it can't be revoked without resetting it.

### Writing a good event

| Google field | Shown on the website as |
| --- | --- |
| Title | Event name |
| Date and time (or "All day") | Date line, e.g. "Sat, Jan 2, 2027, 7:00 PM – 9:00 PM" |
| Location | Location line with a pin icon |
| Description | Short description (plain text, up to 600 characters) |
| First link in the description | "Event details" link |

- Repeating events ("Monthly on the first Saturday") work, including single
  dates you delete or change.
- A cancelled or deleted event disappears from the website.
- An event shows under **Upcoming** until it ends, then moves to **Past**
  (past events are kept for 30 days).

> **Privacy:** everything on these calendars is public on the internet.
> Never put the address of a halfway house, the names of residents or
> participants, phone numbers or prison visiting details on a public
> calendar. For private events, use a general location such as "Long Beach"
> or leave the event off.

## Part 2: Developer and hosting setup

### Check the address before going live

```sh
npm run events:check -- "https://calendar.google.com/calendar/ical/…/public/basic.ics"
```

This prints how many events it found and the next 15 events with their types.
If it fails, the calendar is usually not public yet or the wrong address was
copied. Run it with no address to check the URLs already set in the
environment.

### Environment variables

Set these on the host (see `.env.example`):

| Variable | Purpose |
| --- | --- |
| `EVENTS_SOURCE=google-calendar` | Turns the Google source on |
| `GOOGLE_CALENDAR_ICS_URL` | General calendar (Option A); type comes from the description |
| `GOOGLE_CALENDAR_ICS_URL_GIVEAWAY` | Calendar whose events are Monthly Giveaways (Option B) |
| `GOOGLE_CALENDAR_ICS_URL_COMMUNITY` | Calendar whose events are Community Events (Option B) |
| `GOOGLE_CALENDAR_ICS_URL_RETREAT` | Calendar whose events are Retreats (Option B) |

Set at least one URL. Optional tuning:

| Variable | Default | Purpose |
| --- | --- | --- |
| `EVENTS_TIMEZONE` | `America/Los_Angeles` | Time zone used to show times |
| `EVENTS_CACHE_TTL_MINUTES` | `15` | How often the site re-reads the calendars |
| `EVENTS_LOOKAHEAD_DAYS` | `365` | How far ahead to list events |
| `EVENTS_LOOKBACK_DAYS` | `30` | How long past events stay listed |
| `EVENTS_FETCH_TIMEOUT_MS` | `8000` | How long to wait for Google |

The server logs a warning at startup if `EVENTS_SOURCE=google-calendar` is set
without any calendar URL.

### If Google is unreachable

- The site keeps showing the last good copy of the events and tries again
  after a minute.
- If it has never loaded the calendars (for example right after a restart),
  it shows `data/events.json` instead.
- If any one calendar fails, the whole refresh is treated as failed, so the
  page never shows a partial list.

### Rollback

Set `EVENTS_SOURCE=json` (or remove it) and restart. No template changes are
needed.

## Code map

- Route: `GET /events` in `routes/pages.js` (`?past=1`, `?type=giveaway|community|retreat`)
- Upcoming/past split: `lib/content.js` (`getEventsByPastFlag`, by end time)
- Sources, parsing and cache: `lib/events-source.js`
- Templates: `views/pages/events.njk`, `views/partials/event-list.njk`
- Tests: `test/events-source.test.js` with `test/fixtures/calendar.ics`

### JSON event fields

For `data/events.json`, each event takes `title`, `date` (display text),
`dateValue` (ISO date for sorting), optional `endValue`, `location`,
`description`, `url` and `type` (`giveaway`, `community` or `retreat`).
