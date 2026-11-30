# Round 8: calendar (his schedule on Google Calendar, so his phone alerts him)

## What it does
`/calendar` (More, Google Calendar; the claude.ai build only). One click ("Send my schedule to Google Calendar")
makes the first connector call (`list_calendars`, which asks him for consent), picks a calendar named
"Chronicle" or else his main one, turns `settings.calendar.on` on and runs a pass. After that
`CalendarMirror` (mounted in App.tsx) runs a pass when the page opens (after the save's first read) and 5 s after
any game change, at most once a minute; "Send now" runs one at once. Each timed event gets
`overrideReminders: [{popup, alertMin}]`, so Google Calendar alerts his phone. No model call anywhere; no polling.

## Files
- `mirror.ts` (pure): `wantedEvents` (plan blocks today+tomorrow, dated items today..+14, routine windows
  today+tomorrow, timetable classes when switched on, breaks never), `planOps`, markers, fingerprints, error lines.
- `runMirror.ts`: `runPass` (the calls), `listCalendars`, `chooseCalendar`, `removeFuture`.
- `loop.ts`: one pass at a time; `mayCallUnasked` (permissions `mcp:Google Calendar` granted, the connector
  listed as `connected`, or a call already answered in this view). Without it an automatic pass waits for a click.
- `status.ts`: last pass time and counts (localStorage `chronicle.calendar.last`), running, last error code.
- `queries.ts`, `CalendarScreen.tsx`, `CalendarMirror.tsx`, `part.ts`, `fakeMcp.ts` (unit-test fake).
- Outside the folder: `CalendarLink.start?` (optional) in `types.ts` and the repo draft type;
  `FakeCalendarHost` + `withCalendar` appended to `e2e/hostFake.ts`; `e2e/calendar.spec.ts`.

## Data
Reads profile settings, `dayLogs.plan`, `dated`, `routines`, `routineLogs`, `timetable`. Writes only
`calendarLinks` (via `calendarLinkRepo`) and `settings.calendar` (`on, calendarId, calendarName, what, alertMin`).

## Part
No tool fields, no looks. `screens: { calendar }`, a rule (332 chars), `context()` one line: on/off, which
calendar, what goes, alert minutes, last sent, last error. Undefined outside the claude.ai build.

## Must not break
- Every event's description ends with the line `chronicle:<key>`; only events with it are ever touched.
- Before any create on a calendar date, that date is listed once (`fullText: "chronicle:"`) and matching events
  are adopted; twins: the linked one (else the oldest by `created`) stays, the rest are deleted.
- A link is `unsure` during each write. Codes that mean the call never ran (`neverRan`) undo the mark; anything
  else (`server_unavailable`, `upstream_error`, `tool_error`, unknown) leaves it for the next pass to check
  against the list. Writes are never retried; a read is retried once only when `retryable`.
- Times are wall-clock with no offset and never a `timeZone`; a time before the rollover hour is on the next
  calendar date, `24:00` is next midnight. All-day: `allDay: true`, T00:00 to next T00:00, no reminders.
- Done or dropped: removed only while its start is still ahead (all-day: while its date is not over).
- `notificationLevel: "NONE"` on every write. Links of days before yesterday are cleared each pass.
