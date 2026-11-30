# Round 12: the browser's own microphone where the host offers none
Reported 30 Nov (iPhone, Claude app and Safari): Voice check says host dictation is "not offered".
Mic paths now: host `dictation` -> browser `SpeechRecognition` / `webkitSpeechRecognition` -> keyboard talk.
- `src/lib/claude/browserDictation.ts`: the Web Speech adapter, the same `DictationHub` shape (`kind: 'browser'`),
  so hands-free, "Hey Claude" and echo handling run unchanged. `continuous` + `interimResults`; `lang` en-IN for
  `en` / `en-IN`, else the browser's. `start()` calls `recognition.start()` in the tap and reports `starting` at
  once (a permission prompt may take longer than the 1.5 s watch); `listening` on `start`/`audiostart`; 10 s
  with no sign ends the session (`upstream_error`). Ends by itself -> started again (250 ms; after a start that
  never heard, 600 ms x failures; 3 in a row -> `idle: upstream_error`, "The microphone or the speech service
  failed"). A guess never made final when it ends is sent as final. `not-allowed`, `service-not-allowed`,
  `audio-capture` -> `killBrowserMic` + `killMic`, `idle: not_granted`, the fail-over note, keyboard talk.
  `no-speech`, `aborted` ignored. `stop()` really stops (waits for `end`, 1.5 s at most; no restart after).
- Pause: while the device's voice speaks, recognition is aborted (`paused`) and started again 200 ms after it
  ends (iOS: they fight over the audio session). Cost: on this path "Hey Claude" or "stop" said over the voice
  is not heard; the Stop button still works. The host path keeps barge-in as before.
- `voice.ts`: `getDictationHub()` = host hub, else (hosted only) the browser adapter unless flagged, else null.
  `getHostDictationHub()` / `useHostDictationHub()` give the host's alone. Host behaviour is unchanged.
- `useVoice.ts`: an `idle` with a dead-mic reason after the mic was killed shows `MIC_FAILOVER_NOTE`.
- Voice check: new row "Browser speech recognition" (absent / not tried beside host dictation / refused
  earlier / started / refused: code / start failed: code / nothing in 1.5 s); a refusal sets the flags. The
  verdict names host, browser or keyboard.
- e2e: `webspeech.spec.ts` (fake recognition); `phonetalk` and console "no voice" remove recognition in setup.
Not verifiable here: whether the claude.ai frame on iOS allows recognition at all, whether a restart on `end`
works without a new tap (if not: 3 failures, the note, tap again), and how iOS treats recognition beside
`speechSynthesis`. Privacy: Safari's recognition may send audio to Apple; Chrome's to Google.
