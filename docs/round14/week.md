# Round 14: week (weekly review, morning digest, Siri text)

All with no model call. No migration, no table, no new stored field.

- `/week` and `/week/YYYY-MM-DD` (any day moves to its Monday), Day chip "Week" (last in the strip). Default
  the last full Monday to Sunday; arrows move a week and stop at this week ("This week so far").
- `src/features/week/build.ts` (pure, tests): daily checks hit of possible per check (`coach/checks.ts`; an open
  check today is not counted), routines done of scheduled and the least kept, promises kept (`sayDo`), weight
  (weekly averages, change on the week before), sleep average, screen time and Instagram (the coach's tracker)
  against the week before, protein average against `targets.proteinG`, study minutes, money out (dropped with
  `excludeMoney`, as are money-area routines). Empty sections are dropped. "Change one thing": the check with the
  worst hit rate, as a fact ("Weight logged 2 of 7 days").
- Days before the game began (`profile.startedAt`) are never counted or missed (here, in the digest and the brief).
- Study minutes: per-day study time is not stored (subjects and topics hold totals and `lastOn`), so the section
  reads trackers whose name says study/studied with a time unit (min or h). Without one it is dropped.
- `read.ts` gathers rows (two weeks; `readFacts` per day). `part.ts`: look kind `week` (`date` picks the week,
  default the last full one), screen `week`. No fields.
- "Talk it through with Claude" (`session.ask`, only where the session exists) sends "Talk my week through with me: <dates>."
- Digest (`hostDigest.ts`): optional `yesterdayMissed` (5), `first` (first timed thing today, past or not),
  `recent` (yesterday back 7 days, at most 70 chars each, numbers only), `weekLine`. Limit 4 KB; `fitDigest`
  drops `recent` oldest first, then the old rule. All in `DIGEST_KEYS` and named in `siri.ts`.
- Brief: Yesterday gets "Checks missed: ..." (four named at most).
- Shared files (added lines): `App.tsx`, `places.ts`, `parts.ts`, chip lists in `places.test.ts`,
  `HubStrip.test.tsx`, `e2e/smoke.spec.ts`, `e2e/console.spec.ts`; `CLAUDE.md` (3 KB -> 4 KB);
  `e2e/live-sync.spec.ts` (digest size check 3000 -> 4000); `coach/part.test.ts` ("is registered last" ->
  "is registered", since `week` is now last).
