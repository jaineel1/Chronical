# Round 8, core: speed, the place a line is said from, notes and memory

## Pace per line (`src/lib/prompt/talk.ts`)
- `paceFor(line, mode, ctx)` gives `quick` | `steady` | `deep`; `paceOptions(pace, {setup})` gives what the host is
  asked: quick and steady `{modelTier:'default', effort:'low'}` (measured on his page with /speed: the quick tier
  starts later than the default tier at low effort, so fast = shorter history + one-round finish), deep `{model: OPUS_MODEL,
  modelTier:'complex', effort:'medium'}` (`'high'` only while `setup` is true). `effortFor` stays as a wrapper.
- Auto: logging, dates, jots and simple lookups are quick; judgment, money, feelings (`FELT`), photos and 2+ jots
  and long lines are steady; planning, setting up, review, "think" and the setup talk are deep. Hands-free: quick, or
  steady for `VOICE_MEDIUM`/feelings, never deep. A part's `space.pace === 'steady'` lifts quick to steady (Auto only).
- The stored setting keeps its keys (`chronicle.voice.effortMode`: auto, low, medium, high), shown as Speed: Auto,
  Fast, Balanced, Deep (in the conversation's settings, `Conversation.tsx`). `AskOptions.pace` forces a pace.

## One round for something to log (`src/features/console/earlyFinish.ts`, wired in `session.tsx`)
- At quick and steady the prompt says: reply first, then the tool calls in the same turn (`TOOLS_FAST` in console.ts).
- `watchFirstRound` wraps the tools. When the first round has settled (nothing in flight after a tick), every call
  was one of `log, plan, remember, show, decide`, no result had `problems / failed / overlaps / skipped` (also inside
  a plan's result), and the streamed text ends a sentence, the session aborts the call and saves the streamed
  text as the finished reply (not cut, spoken as done). `answeredBy` then says the tier that was asked for.
  Never at deep, never after `look`, `propose`, `send_night_log`, never when tonight's letter was asked for.
- "Think deeper" (`think-deeper`) shows under the last answer when it was quick or steady (`answerPace`) and
  sends `THINK_DEEPER_LINE` at deep.

## Lighter prompt at quick (`console.ts`)
- Left out at quick: older day logs (only the last one stays), Recent talks, the mind-web excerpt, Potential and
  the Origin Sheet; a `## History shortened` block says so and points at `look`. Rules, tools, today, the State of
  Me and every part's context stay. `promptSize.test.ts` prints section sizes; demo: deep 44.3k, steady 44.7k,
  quick 38.6k characters (real games save more: their talks and Origin Sheet are larger).

## Where he is talking from
- `readPlace(pathname)` in `session.tsx` uses `partSpaceFor`; the prompt gets `## Where he is talking from` (label,
  rules, `Open now:` note) just before Limits. A note that throws is left out. Home has no place.

## Notes, memory, the day (`KEEPING` in console.ts)
- Notebook page per subject without being asked, lasting facts with remember, never a label he did not use,
  plan the day when asked and offer tomorrow in the evening. Brain: "Learned lately" can list every fact with
  its date (`all-facts`, KnowsTile.tsx, so /read shows it too).

## Voice
- Voice speed (`chronicle.voice.rate`, default 1.25; 1, 1.25, 1.5): `tts.speak(text, {voice, rate})`,
  `TtsHub.setRate` (calls the host's optional `setRate`), and `BrowserVoice.speak(text, {rate})`, clamped 0.7-1.5.
- `CHAT_SILENCE_MS` 1100, `TALK_PAUSE_MS` 1500.

## Speed check (`/speed`, `src/features/more/speedCheck.ts`, `SpeedScreen.tsx`; More, "Your data", hosted only)
- Three lines x three paces, real prompt and schemas; writing tools are stubs ("Kept: ..."), `look` reads for real.
  Nothing is saved. Rounds = 1 + batches of tool calls.

## Also
- `propose set_targets` takes `carbsG` 10-1000 and `fatG` 5-400.

## Do not break
- Keep the early finish limited to the five tools and clean results; a problem must reach Claude in a later round.
- `Voice.rate/setRate`, `VoiceSession.pace/answerPace/thinkDeeper` are optional so test fakes compile.
