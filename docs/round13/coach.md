# Round 13: coach (daily checks, blunt mode, screen time)

All in `src/features/coach/`. No migration, no table; two optional fields (`DayLog.checks`, `Settings.blunt`).

- `checks.ts` (pure): nine checks for a game day: weight, sleep, morning supplements, progress photo (11:00),
  food (15:00), talked to Chronicle, night supplements, screen time sent, plan for tomorrow (the rollover, so a
  night check is never "missed" on its own day). `done | open | missed`, in words on the tile.
- Sleep is `DayLog.sleepHours`: the day log has no bed or wake time fields, so none were invented.
- Photo: a `photos` row on that day. Food: a `meals` row. Talk: a "You:" turn in the day's talk note (jots count).
  Plan: plan blocks or promises on the next day's log.
- Supplements: a live routine whose name holds "supplement" and says morning/night (or whose window starts
  before 12 / from 15:00) is used for that slot; a plain "Supplements" routine is ignored rather than guessed.
  Without one, `DayLog.checks.{suppAm,suppPm}`. A tile tick writes the routine log when there is one.
- `read.ts`: reads and the two tile writes (supplement tick, typed weight 20-300 kg).
- `DailyCheckTile.tsx`: col-span-2 above Steps on the console home. Ticks, weight field, "Take" opens /progress,
  "Tell Claude" (claude.ai build only) sends one line on his press.
- `part.ts` (registered last): `log.checks {suppAm, suppPm}`, `log.phoneUse {date, totalMin, apps [{name, min}],
  pickups}`, look `checks` (8 days). Context "## Daily checks": today's missed/open/done and yesterday's misses
  (checks part capped at 500 chars), screen time and Instagram (yesterday, 7-day average), then the blunt line.
- Blunt mode: `settings.blunt`, off while undefined; switch in Settings, Prompts. Rules are static, so the blunt
  rule rides in the context block (`bluntRule(on)`); it is in the nightly letter's context too.
  The lead turns it on for him.
- Screen time: the total is the day's `screenMin` (the built-in "Screen time" tracker reads it); each app is a
  tracker ("Instagram", "Phone pickups"), minutes not hours (to match `screenMin`), better down, area attention,
  one reading a day (a second screenshot replaces it). Up to 7 days back. The notebook page
  "Phone and Instagram: what works" is made on the first reading when no page has that title.
- Digest: optional `missed` (at most 5) and `blunt`; both in `DIGEST_KEYS` and named in `siri.ts`.
- Shared files: `types.ts`, `parts.ts`, `ConsoleScreen.tsx`, `SettingsScreen.tsx`, `hostDigest.ts`, `siri.ts`
  (added lines), and `health/part.test.ts` (its "is the last part" assertion now "is registered").
- Schema: log grows by about 330 bytes (2655 to about 2990, limit 3900).
