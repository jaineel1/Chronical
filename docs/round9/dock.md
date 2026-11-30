# Round 9: dock (the floating assistant)

What it does: the orb opens the conversation IN PLACE on any screen, and screens open it instead of sending
him to Home.

- State lives in the session (`session.tsx`): `talkOpen`, `talkOpeners`, `openTalk({ openers? })`,
  `closeTalk()` on `VoiceSession` (optional fields, so test fakes compile). React state only: it lasts for
  the visit, across screens, never across a reload. Opening never calls the model or opens a microphone.
- `ask` as screens get it (`askHere`) opens the talk first. Lines the microphone hears use the inner `ask`
  and do not pop anything open (the dock's pill shows them, as before).
- Where it is drawn (`VoiceDockRules.ts`, pure): Home on a wide screen has the column, so no orb and
  `openTalk` changes nothing there. Home on a phone: the orb opens Home's own sheet (`ConsoleScreen` reads
  `talkOpen`). Everywhere else but `/onboarding`: `VoiceDock` draws `VoiceDockPanel`: on a wide screen a
  floating, non-modal `role="dialog"` (400 x min(620, 100dvh - 116) px, above the orb), on a phone the
  same `Sheet` Home uses.
- Focus goes into the panel when it opens and back to the orb when it closes; the orb has
  `aria-expanded` / `aria-controls`; the pill is hidden while open.
- Escape (wide panel): closes it when focus is inside, `preventDefault()` on that keydown only. Two cases:
  in the composer while an answer is written, Esc stops the answer (the session's Esc) and the next Esc
  closes; with focus dropped to `<body>` (Send turns disabled after sending) Esc closes too, unless busy.
- When Claude's `show` moves the screen on a phone, the sheet closes so he sees it; the wide panel stays.
- Kept chips: `Conversation` takes `onNavigate` (defaults to `onClose`); the wide panel keeps itself open.
- Feelings "Talk it through" calls `openTalk({ openers: TALK_OPENERS })` (its own sheet is gone); Claude's
  read stays on `/read`; Goals and Food already used `session.ask`.
- The space of the screen travels with a line from the panel because the session reads the route when
  `ask` runs (tested from `/feelings` and `/now` in `VoiceDock.test.tsx`).

Do not break: one session, one `Conversation` component (no fork); no model call or microphone on open.
Tests: `src/features/console/VoiceDock.test.tsx`, `e2e/dock.spec.ts`.
