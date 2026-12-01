# Round 14: body (bed and wake times, the cut)

No migration, no table. Optional fields: `DayLog.bedAt`, `DayLog.wakeAt` ('HH:MM'), `Settings.cut`
(`{targetKg?, byDate?, startKg?, startDate?}`).

## Sleep times (`src/features/coach/`)
- `sleep.ts` (pure): `parseClock` ("23:30", "1am", "7.30", "midnight"; a bare hour 5 to 11 is evening for bed,
  morning for wake), `sleepHoursFrom` (across midnight), `sleepFill`, `averageClock` (noon-to-noon clock, so
  23:30 and 00:30 average to 00:00).
- A day's times are the night that ended that morning. `log.bed` / `log.wake` write today's; a bed time said
  alone from 18:00 on (or after midnight) is tonight's and goes on tomorrow (`sleepDay`). No date field: budget.
- Sleep hours fill from the two only when none is stored or the stored one came from the old times, so a
  number he typed or one Health wrote is never replaced (no extra "source" field needed). Nights under 1 h
  or over 16 h keep the times and leave the hours.
- Daily check: Sleep is done with hours or both times, shows "7.5 h, 23:40 to 07:10"; "Add"/"Times" opens two
  fields on the tile. Context: one line, last night and the 7-day average bed time and hours.
- coach `part.test.ts` "is registered last" became "is registered" (cut is now last).

## Cut (`src/features/cut/`, `/cut`, Journey chip "Cut")
- `cut.ts` (pure): "this week" is the last 7 days, "last week" the 7 before (rolling, so Monday is not empty);
  pace so far is the least-squares slope over 28 days (needs 7+ days of span); pace since start when a start
  is set; pace needed = to go / days left; tight when above 1% of body weight a week (one neutral line).
- Target through `log.cutTarget {kg, by, start, since, clear}` (inner names kept plain for the drift test; the
  stored names are accepted too). The brief said `plan.cut`, but body has budget only on `log`. Log grows 81
  bytes (bed, wake, cutTarget). A target with no start takes the latest weigh-in of the last 7 days.
- Screen: week average (bone), 28-day SVG line with the target dashed when in range, target tile with form,
  photos: newest beside the newest earlier one of the same angle (else any earlier day), link to /progress.
- Look `cut`, show `cut`, context "## Cut" at most 300 characters.
- Demo: target 70 kg in 70 days, start 73.1 kg on day 1.
- e2e: `e2e/cut.spec.ts`.
