# Round 11: voice in the Claude iPhone app
Reported 30 Nov: "Mic does nothing", "Claude doesn't speak". Every path now fails over visibly.
Mic: host `dictation` -> keyboard talk (the keyboard's mic key) -> typing. Voice: host `tts` ->
`speechSynthesis` -> text only, with "No voice in this view. Answers are shown." once (`voiceNote`).

## Flags (`src/lib/claude/failover.ts`, module level, for the page's life)
- `killMic`: `start()` threw or rejected (all codes but `rate_limited`), or reported idle with
  `unavailable` / `not_granted` / `no_gesture`, or showed no sign (a non-idle state, a partial, a final)
  within `MIC_START_MS` = 1.5 s. The mic is stopped, `canListen` turns false, the composer shows
  `MIC_FAILOVER_NOTE`, and the next tap on the mic focuses the text box synchronously (keyboard talk).
  A late `listening` state revives it (`reviveMic`) for the next press.
- `killHostVoice`: `speak()` threw, rejected, or neither reported `speaking` nor resolved within
  `TTS_START_MS` = 2 s. That piece and the rest go to the browser's voice; `hostVoice` turns false.
  A resolve counts as started (the host contract is "resolves once spoken"): a host that resolves at
  once without a sound cannot be told apart here; the Voice check reports it ("without saying it spoke").
- `browserVoice.ts`: `unlock()` on every press (first a silent "Ready", then an empty utterance; not
  while ours speak). Send, mic, keyboard mic, starter chips, Think deeper, the floating orb and Apply call
  it in the tap. No voice set while `getVoices()` is empty (`voiceschanged` or `onvoiceschanged`
  picks one later); sentences over 180 characters are cut; a tick between `cancel()` and the next
  `speak()`; `resume()` on `visibilitychange`, and a hidden page never counts as a broken voice;
  live utterances are held in a set. The composer text box is 16 px on phones (no iOS zoom).

## Voice check (`/voicecheck`, More, hosted only, no model call)
One tap: focus test on a text box, silent voice unlock, host dictation `start()` (at most 1.5 s, then
stopped), then `speak('Voice check one.')`, then a `speechSynthesis` utterance "Voice check two.".
Rows: device in plain words; microphone offered or not and started / start failed: message / nothing
in 1.5 s; Claude's voice offered or not and started / finished without saying it spoke / failed /
nothing in 2 s; device's voice present, voice count, ended / started / error code / did not start;
text box focus. Then one sentence on which paths Chronicle uses, and "Copy result" (rows plus the
user agent). A failure found by the check sets the same flags as a failed press.
