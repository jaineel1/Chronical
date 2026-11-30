# Round 8: Feelings

A place where he says how he is and Claude listens. Not therapy, not a score.

## What it is
- `/feelings` (`FeelingsScreen.tsx`): "How are you right now?" (five steps, then optional feelings chips, his
  own word, "What is behind it?"; Save keeps a check-in `by: 'you'`, Undo for 8 s); "Talk it through" (the
  ember button, claude.ai build only) opens the `Conversation` in a sheet ON /feelings, so his lines carry the
  space; nothing is sent until he says something; today's check-ins (Remove each); "How you have been" (30 day
  bars of the day average in ash, 7 days against the 7 before, feelings named most); "What goes with better
  days" (only with patterns); "What helps" (the notebook page of that title); the crisis line, always last.
- `FeelingsTile.tsx` (home, `tile`): "How are you, really?", one press keeps a check-in with Undo, last check-in.
- `lib.ts` (pure): mood words, `moodOf`, day averages, `series`, `weekCompare`, `topFeelings`, `patterns`.
  Patterns: at least 10 days with check-ins in the last 60, at least 4 days each side, a gap of 0.5 or more.
  Sleep 7 h or more against under 6 (6 to 7 left out); workout = `workoutMin > 0` or a `workoutType`, else
  none (days with a day log only); phone-free evening only where it was said either way.

## Data
Reads and writes `checkins` through `checkinRepo` (unchanged). Reads `dayLogs` (sleepHours, workoutMin,
workoutType, phoneFreeEvening) and the page "What helps" (`pageRepo.byTitle`). Writes nothing else.

## The part (`part.ts`)
- `log.checkin` `{mood, energy, feelings, note}`: one check-in `by: 'claude'`. Mood must be a whole 1 to 5 or
  one of the five step words, else nothing is kept and a problem says why. A bad energy is left out; more than
  six feelings keeps the first six; the same check-in sent again within 15 minutes is not kept twice.
- `look` kind `feelings` with `from`/`to` (default 14 days, at most 92): one line each, averages, week compare.
- `context()`: "## How he has been" (last check-in, 7 against 7, days quiet when over 3), at most 700 chars.
- `rules` (672 chars, the brief's sentences), `space` (`/feelings`, pace `steady`, `note()` = today's
  check-ins), screen `feelings`. `excludeMoney` strips money from his lines in look and context.

## Must not break
- A check-in changes nothing else: no points, streaks, quests, stats (`part.test.ts` checks).
- The crisis line text and its `tel:14416` / `tel:112` links are fixed wording (`CrisisLine.tsx`, tested).
- No model call anywhere on these screens. No diagnosis or labels in any copy or rule.
