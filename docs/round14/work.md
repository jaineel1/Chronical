# Round 14: work (projects and hours)

Projects he works on and the time he puts in, entered by Claude; `/work` shows them, `/work/:id` fixes them.

## Data
- Tables `projects`, `workSessions` (schema 7, already in place). Repository `src/data/projectRepo.ts`: `add`,
  `update` (empty text clears, `dueDate: null` clears, a non-http(s) link throws), `setStatus` (active is stored as
  absent), `archive`, `list(today)` with totals (`weekMinutes` Monday to today, `totalMinutes`, 4 `weeks`),
  sessions `addSession`, `updateSession`, `removeSession` + `restoreSession` (undo), `forProject`, `between`.
  Pure: `cleanMinutes` (whole, 1 to 960), `cleanLink` (http/https only), `weekStart`, `totalsFor`, `byNeed`.
- No new stored field. Demo: 3 projects (Carecay due in 30 days, a clinic site due in 9 with 0 h this week,
  one paused), 8 sessions over two weeks, at the end of `seedDemo()`.

## The part (`src/features/work/part.ts`, registered last)
- `plan.projects` {name, client, dueDate, outcome, status, link}: creates or changes by name (`matchName`, put-away
  ones are brought back); `dueDate: none` clears; bad dates, links and statuses are problems. 203 bytes.
  `link` is not in the schema (budget); it is read and named in the tool notes.
- `log.work` {project, minutes, text}: a session for today; the same line within 15 minutes is "Already kept";
  an unknown project is a problem (Claude files it with `projects` first). 179 bytes.
- Look `work` (every project + last 7 days; with `name` one project and its sessions). Show `work`.
- Context "## Work" (at most 500 chars): "Needs time:" the nearest-due active project within 14 days (or late) under
  2 h this week, then each active project with due, hours this week and in total. Space `/work` (steady).
- No plan `describe` clause: `partsWiring.test.ts` expects the upcoming part's clause last on plan.

## Screens
- `/work` (Journey chip "Work"): bone "Needs time" tile, Active (nearest due first, 4-week bars, Ask Claude
  what to work on in the claude.ai build, add a project), Paused and done (quiet), Put away.
- `/work/:id`: hours this week and total, bars, outcome, link (new tab, http/https only, never fetched),
  status chips, Edit details, Put away; sessions by day, tap to fix (minutes, 1:30 or 1.5h), Remove with undo.

## For the lead
- `DayLog.deepWorkHours` (a number field on `log`) is separate and not written here. Sessions are per project
  and may be shallow; deep work is his own daily figure. Summing sessions into it would double count when
  he says both; if wanted, show session hours beside it rather than writing it.
- `coach/part.test.ts` "is registered last" became "is registered" (work is now last).
