# Architecture

## Principles

1. **Local first.** IndexedDB (Dexie) is the source of truth. Every row has `id`, `createdAt`, `updatedAt` so
   a sync layer (SQLite + PowerSync, or Supabase) can be added without touching screens.
2. **The player owns the loop.** No API keys are needed. The app writes prompts; the player carries them to
   Claude and back. An optional API key path exists in Settings for one-tap nights. In the claude.ai build the
   page asks Claude itself, on the player's own account, and only when the player asks (Ask Claude on a hand-off,
   a line to the voice console); copy and paste stays available next to it.
3. **Pure logic is pure.** Parsers, prompt builders, the Origin Sheet compiler and the game math are plain
   functions with unit tests. Screens are thin.
4. **One design system.** Ember (`docs/design-ember.md`): one dark world of rounded tiles, `Tile` or
   `SectionHeader` + `Section`, one ember accent per screen, line icons, pixel sprites only where the art is the
   content. No borders, shadows or gradients on tiles.

## Layers

```
src/app        HashRouter, Shell (compact top row, floating phone nav, desktop rail), RequireOnboarded, shell context;
               claude.ai build: HostGate (waits for the save in the account), HostSave (runs the save rounds)
src/theme      tokens.css — Tailwind v4 @theme tokens, base styles, .letter prose
src/ui         primitives (SectionHeader, Bar, StatRow, Button, Chip, Field…), icons, PixelSprite, sprites,
               PromptHandoff (copy prompt → open Claude → paste reply)
src/data       types.ts (entities), db.ts (Dexie schema v1), repo.ts (repositories, backup, reset),
               hooks.ts (useLiveQuery hooks), seed.ts (demo world + DEMO_REPLY_MD)
src/lib        dates (day keys, 4 AM rollover), clipboard, game/ (level curve, daily delta, streaks, apply,
               quests: letter quests vs promises), prompt/ (shared preamble, nightly, weekly, deep, origin, skill,
               lore, console, talk, retired: what a fresh start retired), claude/ (host capabilities, voice),
               parse/ (sections,
               reply, weekly, origin, skill, lore), compile/ (originSheet)
src/features   morning, campfire, you, map, people, vault, onboarding, editors, now, web, console — one folder per
               screen
```

## Data model

Dexie tables (see `src/data/db.ts`): `profile` (one row: name, settings, Origin Sheet, State of Me,
onboarding progress), `pillarState`, `subStatState`, `routines`, `routineLogs`, `goals`, `milestones`,
`visionItems`, `dayLogs` (one per day key, holds both what the player logged and the parsed reply),
`affirmations` (kept ones), `foods`, `meals`, `skills`, `achievements`, `assessments`, `people`, `contacts`,
`books`, `lessons`, `lore`, `prompts` (every prompt and its reply: the training set), `digests`.

### Points and levels

Sub-stats hold points. A pillar's points are the mean of its four sub-stats. Level = `10 × log2(1 + points/50)`,
one decimal, no cap. The player's level uses the same curve over the mean of the five pillars.

Each night the app computes **routine deltas** (Σ weights done − 0.5 × Σ weights skipped, floored at −5 per
pillar) and applies them when the log is sent. Claude's `## STATS` lines are judgment adjustments on top
(−3…+3 per pillar, optional sub-stat lines, skill re-rankings as `Name A -> B`). Both are stored on the
`DayLog` (`routineStats`, `stats`) with `statsAppliedAt`, so a re-pasted reply reverts and re-applies cleanly.

### Streaks and shields

Streaks are derived from logs (consecutive scheduled days done). Each routine gets one shield a week; a shield
silently covers one miss. After that a miss breaks the streak and produces a warning, never a penalty beyond
the −0.5 × weight.

## The loop

```
                                      ┌─▶ clipboard ─▶ Claude ─▶ clipboard ─┐       (every build)
Campfire ─ gather ─▶ buildNightlyPrompt ┤                                     ├─▶ parseNightlyReply ─▶ DayLog
                                      └─▶ sampler (Ask Claude) ─────────────┘       (claude.ai build)
                                                                                   ├─▶ applyNightStats
                                                                                   └─▶ prompts (dataset)
```

Both paths end in the same `onReply` of `PromptHandoff`, so a reply is parsed and saved the same way whether it
was pasted or asked for. In the claude.ai build *Send tonight's log* from the voice console runs the same three
steps (`features/console/night.ts`: close the night, ask, accept the reply).

Prompt layers: game-master preamble and voice → task and exact reply format → `---` → State of Me →
goals, quiet people, books and lessons, skills → month digests → last 14 compressed days → tonight in full.
Deep mode adds the last 90 days and the Origin Sheet. `excludeMoney` strips money lines.

Other prompts share the preamble: **origin** (Origin Sheet → State of Me, skills, routines, goals, first
letter), **weekly** (digest + State of Me rewrite), **monthly** (digest), **skill rank** (ASSESSMENT /
NEXT_MILESTONES), **lore** (free text about an item → FACTS / ACHIEVEMENTS / LESSONS / UPDATES / REPLY).

All parsers are built on `src/lib/parse/sections.ts`, which splits tagged markdown on `## HEADER` lines and
tolerates the ways Claude tends to write headers. A nightly reply without `## BRIEF` is rejected and kept as a
raw draft so nothing is lost.

## Voice console

The home route of the claude.ai build (`src/features/console/`): tiles of the day (`ui/`, each opening a detail
sheet) and the conversation with Claude (`Conversation.tsx`; a sheet on the phone, a column beside the tiles on
desktop). Every word follows one path:

```
words ─▶ useVoice ─▶ session.ask ─▶ gatherNightlyInput + readConsoleExtras
                                   ─▶ buildConsoleContext / buildConsoleMessages
                                   ─▶ sampler (Opus by name, "complex" tier as fallback) with the page's tools
                                        └─▶ tools write through repositories and report what they kept, and where
                                   ─▶ reply saved into the day's talk note ─▶ spoken (talk mode, replies on)
```

- `useVoice` turns speech into lines. Talk: Speak or Space opens the microphone, a pause sends. Wake: the
  microphone stays open and only what follows "Hey Claude" is taken. Typing goes straight to `session.ask`.
- `VoiceSessionProvider` (`session.tsx`) sits above the routes, so a talk carries across screens. It saves the
  line into the day's talk note before Claude answers, so a failed answer loses nothing. A new line never waits:
  it cuts the answer being written (kept in the talk, marked as cut) and is answered with the whole talk. Stop and
  Esc stop the answer, the voice and tonight's letter. While tonight's letter is being written a line is held and
  sent once the letter is in.
- The prompt (`src/lib/prompt/console.ts`) is Claude speaking as itself, not the game master: it is the one prompt
  that does not open with `GAME_MASTER_PREAMBLE`. It is rebuilt for every line from the game as it stands: the
  clock, today's timeline, plan and timetable, routines, goals, promises (today, late, ahead), the letter's quests,
  targets, pending proposals, what is no longer current after a fresh start, potential, names to match, recent
  talks, the State of Me, the mind web, skills and recent days, and today's log so far. The last 30 turns of the
  day travel as the conversation.
- Tools (`voiceTools` in `commands.ts`). Written at once: `log` (today's numbers, routines, meals, notes,
  contacts, quests and promises done), `plan` (a day's time blocks and the promises for that day), `remember`
  (the mind web). Proposed only: `propose` (routines, goals, milestones, targets, timetable, State of Me, fresh
  start, people, skills, sub-stats), applied by `decide` after a yes in a later message, or by Apply. Read-only:
  `look`. Also `show` (a screen or a pillar) and `send_night_log`. Each kept item is shown under the reply with
  its shelf.
- Promises are quests with `by: 'talk'` on the day they are due. Morning shows them under *Promised*, apart from
  the letter's quests (`src/lib/game/quests.ts`), and the nightly prompt lists them on their own line.
- Start fresh (`fresh.ts`) archives every routine (`archivedAt`) and parks every active goal; the console and
  nightly prompts then leave their mind-web nodes out and label an older State of Me (`src/lib/prompt/retired.ts`).
- The talk note is a rant note, so tonight's letter reads the whole day's talk.

## Routing

HashRouter, so the build runs from any static path. `/onboarding/*` is outside the shell. Inside it:
`/` Morning (the voice console in the claude.ai build, with Morning at `/morning`), `/campfire`, `/you`, `/map`,
`/people`, `/vault/*`, `/edit/*` (routines, goals, skills, people, books, vision).

## Testing

- Vitest with jsdom and `fake-indexeddb`: unit tests beside the code, data-layer tests in `tests/`.
- Playwright: `e2e/smoke.spec.ts` plus one spec per feature; two projects, phone 390×844 and desktop 1280×800.
  Screenshots are written to `e2e/output/` and compared by eye against the design canvas.

## Later phases

Sync (Supabase or PowerSync mirroring the same tables), progress photos (OPFS + encrypted sync), money,
Apple Health / Health Connect via Capacitor, wardrobe on the character, notifications, and a local model
fine-tuned on `prompts` (exported as JSONL from the Vault) to replace the paste loop.
