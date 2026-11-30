# Round 10: brief

**What it is.** `/brief` (Day place, chip "Brief", last in the strip): his briefing, built only from what is
stored, no model call. Six sections, each at most 5 lines ("and N more" past that), empty ones dropped:
Today (clock blocks still to come, then routines not done), Late and due today (dated items, to-dos, promises
of the last 14 days, exams today), Coming up (dated items in 7 days, exams in 14, days left), Yesterday
(routines done of scheduled, missed ones, kcal and protein against `settings.targets` when meals were logged,
the last check-in's mood as a number), People (up to 3 quiet past `contactEveryDays`; 21 days for family,
close and partner when that is 0; never-contacted people are skipped), This week (say-do, streaks with no
shield left that missed yesterday).

**Files.** `src/features/brief/build.ts` (pure: `buildBrief`, `briefText`, `briefSentences`,
`briefDigestLines`), `read.ts` (the reads, no React; reads `todos` and `studySubjects` through `db`, imports
no file of those features), `queries.ts` (`useBrief`, live, per minute), `BriefScreen.tsx`,
`useReadAloud.ts`, `part.ts`. Tests beside each; `e2e/brief.spec.ts`.

**Screen.** Ticks write through existing repos: dated items (`datedRepo.setDone`), promises
(`setQuestDone`), routines (`tickRoutine` from the Day). To-do lines have no tick (their repo is another
worker's). "Read it to me" uses `useTtsHub` sentence by sentence, Stop cancels, leaving the screen stops only
its own reading; hidden with no host voice. "Plan today with Claude" sends `PLAN_LINE` via the session;
hidden outside the claude.ai build.

**Part.** Look kind `brief` returns `briefText`, the same text the screen shows. No fields, no context
block, no rules (the prompt already carries the day). Screen word `brief`.

**Digest.** Optional `brief?: string[]` (at most 5, the first lines of sections 2 and 3), in `DIGEST_KEYS`
and in `fit()`. `siri.ts` names it. Money: with `excludeMoney`, bills, the money area and amounts stay out
of every section, as in the digest.

**Do not break.** One builder feeds the screen, the look and the digest: change wording there only.
