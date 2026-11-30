# Apple Health (round 11, worker health)

A web page cannot read HealthKit, so an iPhone Shortcut builds one line a day and Chronicle files it with no model call.
- The line (`src/features/health/line.ts`, pure): `health [YYYY-MM-DD|today|yesterday] steps= sleep= weight= active= resting= workout= distance=`.
  Units fixed: steps, hours, kg, kcal, bpm, minutes, km. Keys optional, any order, aliases (`rhr`, `kg`, `km`...), unknown keys ignored,
  empty values skipped (a Shortcut variable with no sample). Every word after `health` must be a date or a pair, else it is not a Health
  line (so "health is fine today" stays a sentence). Dates ahead or more than 7 days back refuse the whole line. Each value is range-checked;
  bad ones are refused, the rest kept. "11,352", "1,00,000", "72,4" and sleep "6:30" are read. First line only, cut at 300 characters.
- Filing (`apply.ts`, `applyHealthLine(text, {today?, now?})` → `{ok, kept, refused, date, ignored, changed}` or null):
  steps, sleep, weight, workout go into the day log; active energy, resting heart rate and distance are readings on trackers
  "Active energy", "Resting heart rate", "Distance" (made on first use, area body), noted `from Health`, one per day.
  `DayLog.fromHealth` (new OPTIONAL field) records what Health wrote; a field is replaced only while it still equals that value.
  His own numbers and his own tracker readings that day are never written over (refused, "kept yours"). Same line twice: `changed` 0.
  Decision: steps and workout minutes have day-log fields, so they go there, not onto "Steps"/"Workout minutes" trackers (the built-in
  Steps tracker already reads the day log).
- Screen `/health` (every build, More → The day, after Talk from anywhere): last 7 days (his own numbers marked "yours"), paste box with
  Paste and File it, setup steps, the template and Chronicle's address with Copy. The Ask Claude route shows only in the claude.ai build.
- Part (`part.ts`, last in `parts.ts`): no tool fields; context `## Apple Health` with today's and yesterday's Health numbers (≤300 chars);
  look kind `health` (14 days); rules say no number is judged and nothing is a diagnosis. `siri.ts` gained one sentence: a `health ` line
  goes into the inbox unchanged.

## Two call sites for the lead (not wired: `session.tsx` and `Conversation.tsx` belong to another worker)
1. Inbox, `session.tsx`, in the `InboxHandler` right after `if (!clean) return;`:
   `if (await queueSave(() => applyHealthLine(clean, { today: freshDate() }))) return;`
   (filed, item deleted; a refused line also returns so it never loops; the demo is already excluded by `takesInbox`).
2. Composer, `Conversation.tsx`, in the submit handler before `session.ask(line)` (no photos attached):
   `const r = /^\s*health\b/i.test(line) ? await applyHealthLine(line) : null; if (r) { clear the box; show "Kept: …" / "Not kept: …" as the notice; return; }`
   Prose that starts with "health" returns null and goes to Claude as before.

Not verified: Shortcuts action names vary by iOS version; the Ask Claude route depends on the Claude app's Shortcuts action reaching the store.
