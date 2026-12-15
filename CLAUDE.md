# Chronicle — conventions

Chronicle is a local-first web app that keeps a person's real life as a game: five pillars (Body, Skin, Mind,
Work, Dopamine) with four sub-stats each, routines with real costs, goals on a map, a people tree, and a
nightly "Campfire" log that is compiled into a prompt, pasted into Claude, and whose tagged-markdown reply is
parsed back into a Morning letter, quests, stat deltas, warnings, insights and a lesson.

Read this file before touching anything. The look is specified in `docs/design-ember.md` ("Ember"); the rules
an engineer needs at a glance are in "Visual system" below.

## Commands

```
npm run dev          # vite dev server
npm run typecheck    # tsc --noEmit (strict, noUncheckedIndexedAccess)
npm test             # vitest run (jsdom + fake-indexeddb)
npm run build        # typecheck + vite build (PWA)
npm run e2e          # playwright (builds nothing; runs against `vite preview` on :4173 — run `npm run build` first)
npm run icons        # regenerate public/icons from scripts/icons.mjs
npm run desktop      # build and run the Windows app (Electron) from the working copy
npm run desktop:dist # build the Windows installer into release/ (does not publish)
npm run artifact     # build, then write dist-artifact/site/ for publishing as a claude.ai artifact
```

The Windows app (`electron/main.ts`, `electron-builder.yml`) serves `dist/` from `app://chronicle`. Every push to
`main` publishes a new installer to GitHub Releases (`.github/workflows/desktop.yml`), and installed copies update
themselves from the **Latest** release, so other workflows must not mark their releases as latest.

All three of `typecheck`, `test`, `build` must be green before you report done.

## Stack

Vite 6 · React 19 · TypeScript strict · Tailwind v4 (`@theme` tokens in `src/theme/tokens.css`) · react-router v7
(**HashRouter**, so links are `#/campfire`) · Dexie 4 + `dexie-react-hooks` (IndexedDB) · vite-plugin-pwa ·
self-hosted fonts via `@fontsource` (no network fonts) · Vitest · Playwright.

Path alias: `@/` → `src/`. No default exports. Named exports, one component per file where it matters.

## Repo map and ownership

```
src/app/            router (App.tsx), Shell (top bar, bottom nav, desktop rail, Page), RequireOnboarded     — foundation
src/theme/          tokens.css                                                                            — foundation
src/ui/             primitives.tsx, icons.tsx, PixelSprite.tsx, sprites.ts                                 — foundation (add, don't rewrite)
src/data/           types.ts, db.ts (Dexie schema), repo.ts (repositories), hooks.ts (live hooks), seed.ts  — foundation (add, don't rewrite)
src/data/           migrations.ts (schema changes, see "Updates"), sync.ts + syncState.ts (GitHub sync)
src/lib/dates.ts    day keys, rollover, formatting                                                         — foundation
src/lib/game/       level.ts (foundation) · pillars/streaks/shields/daily delta (Agent Loop)
src/lib/prompt/     nightly.ts, origin.ts, weekly.ts, deep.ts (Agent Loop) · skill.ts, lore.ts (Agent World)
src/lib/parse/      reply.ts — the tagged-markdown parser (Agent Loop)
src/lib/compile/    originSheet.ts — 118 answers → markdown (Agent Onboarding+Vault)
src/features/morning, campfire       Agent Loop
src/features/onboarding, vault       Agent Onboarding+Vault
src/features/you, map, people, editors   Agent World

claude.ai build (see "The claude.ai build" below):
src/lib/claude/     host.ts (window.claude capabilities), voice.ts (dictation and speech hubs), useHost.ts (hooks)
src/features/console/  the home screen: ConsoleScreen.tsx (tiles + conversation), Conversation.tsx, session.tsx (provider),
                    useVoice.ts, wake.ts, commands.ts (tools), look.ts (the look tool), fresh.ts (start fresh),
                    queries.ts (console prompt extras), night.ts (send tonight's log), MoreMenu.tsx, Orb.tsx, VoiceDock.tsx
src/features/console/ui/  the tiles (Now, Level, Today, Pillars, Numbers, Quests, Knows), Tile, Sheet, markdown
src/app/HostGate.tsx  holds onboarding back until the first save round says whether the account holds a game
src/features/vault/backupText.ts  a backup pasted as text (Copy backup / Paste a backup) between builds
src/features/talk/  /talk (redirects to the console) and queries.ts for the day's talk note
src/data/           hostSave.ts (the save in the artifact store) + hostSaveState.ts (its state for the shell)
src/data/           hostDigest.ts (summary for the daily push) + hostInbox.ts (lines from outside the page)
src/app/HostSave.tsx  runs the save rounds; renders nothing
src/lib/prompt/     console.ts (the console prompt) + talk.ts (talk data, the talk note format) + retired.ts (fresh start)
src/lib/game/       quests.ts (letter quests, period quests and promises told apart; pure)
src/lib/game/       potential.ts (each pillar 90 days out; pure)
```

Stay inside your directories. If you need something from a shared file (`types.ts`, `repo.ts`, `hooks.ts`,
`primitives.tsx`, `sprites.ts`), **add** a new export; never rename or change the signature of an existing one.
Put feature-specific helpers in your own feature folder.

## Data layer rules

- Screens read through hooks in `src/data/hooks.ts` (`useLiveQuery`) or write through repositories in
  `src/data/repo.ts`. Screens never import `db` directly except for read-only `useLiveQuery` callbacks that
  are specific to one screen (put those in `src/features/<x>/queries.ts`).
- Every row has `id`, `createdAt`, `updatedAt`. Create rows with `stamp<T>(draft)`; update with `patch`
  or the repo's `update`. Never hand-write timestamps.
- Day keys are `'YYYY-MM-DD'` with a 4 AM rollover: `todayKey(profile.settings.rolloverHour)`. A log at
  1 AM belongs to the previous day. Use helpers from `@/lib/dates`; never `new Date().toISOString().slice(0,10)`.
- `DayLog.date` is unique. `dayLogRepo.ensure(date)` creates it on first touch.
- Points and levels: sub-stats hold points; `pillar.points` = mean of its four sub-stats and is recomputed by
  `gameRepo.addPoints` / `setSubStatPoints`, never written directly. Level = `10 × log2(1 + points/50)`
  (`levelFromPoints` in `src/lib/game/level.ts`), one decimal, no cap. A pillar-level delta ("Body +2")
  moves all four sub-stats by +2; a sub-stat delta ("Body/Endurance +2") moves one sub-stat by +2.
- The site, the Windows app and the iPhone app: nothing leaves the device unless the player copies text or
  pastes it, turns on GitHub sync (Vault → Sync), or uses the optional BYO API key path in the Vault (off by
  default). The claude.ai build (`isHosted()`) adds two things and nothing else: the game is kept in the
  player's private part of the artifact's store (`data/users/<id>/`, `src/data/hostSave.ts`), and a prompt goes
  to Claude on the player's own account when they ask (Ask Claude on a hand-off, a line said or typed to the
  console, Send tonight's log). No other network code in any build.
- Demo world: `seedDemo()` in `src/data/seed.ts` (Day 23). `settings.demo === true` while it is active.
  `DEMO_REPLY_MD` is the canonical sample reply: the parser must parse it, and the Morning screen must render
  the seeded `DayLog` for yesterday in full (letter, quests, stats, warnings, patterns, lesson).

## Updates: old data must keep working

The player's game lives on their devices and in their sync repo for years. Every update must open it as it is.

- **Never edit `version(1)` in `db.ts`, and never edit or remove a shipped entry in `src/data/migrations.ts`.**
  Any change to stored data (new table, new index, renamed/reshaped field, a new setting that needs a value)
  is a new entry appended to `MIGRATIONS` (`version` = previous + 1): `stores` for index changes, and a pure
  `upgrade(tables) → tables` for row changes. The same entry upgrades IndexedDB, old backups and sync files.
- A new table also goes into `TABLE_NAMES` in `db.ts`, or backups and sync skip it.
- New optional fields need no migration if every reader handles `undefined`. A new required field, or a
  new `Settings` key, gets a migration that fills it (merge `DEFAULT_SETTINGS` under the stored settings).
- With each migration, export a backup from the new build into `tests/fixtures/backup-schema-<version>.json`.
  Never edit or delete an existing fixture: `migrations.test.ts` imports every one into the current build.
- Backups and the sync file carry `schema`. An older app refuses newer data (`NewerDataError`, "Update this
  device first") instead of writing old-shaped rows over it. Do not weaken that check.
- Never delete a feature's data when removing or reworking a feature: migrate it or leave it in place.
- `npm test` gates every release: the Pages deploy, the iPhone build and the Windows app all stop on a failure.

## Game rules (from the spec — implement exactly)

- Daily pillar delta = Σ weights of routines done − 0.5 × Σ weights of scheduled routines skipped, floored at −5.
- One shield per routine per week (`Routine.shields`, reset when `shieldWeek !== weekKey(today)`); a shield
  silently covers one miss and keeps the streak. A break after that produces a **warning**, never a penalty.
- Skills are 1–100; +0.1 per logged hour between Claude assessments. Bands: Beginner 1–19, Capable 20–39,
  Solid 40–59, Advanced 60–79, Expert 80–94, Elite 95–100.
- Nightly prompt = system rules + State of Me + last 14 day logs (compressed) + month digests + tonight.
  Deep mode adds the last 90 logs and the Origin Sheet. `excludeMoney` strips money figures.
- Reply format (headers exact, order free, unknown headers kept verbatim as extra sections):

```
## BRIEF            letter, 150–400 words
## AFFIRMATIONS     - lines; each must contain a number or a noun from the player's log (else flagged)
## QUESTS           - [Pillar] text | reward: text
## STATS            Body +2 · Mind -1 · Body/Endurance +1 · Running 62 -> 64
## WARNINGS         - lines
## INSIGHTS         - lines
## LESSON           one sentence
```

  Missing `## BRIEF` → reject the paste, keep it in `DayLog.rawDraft`, tell the player what is missing.

## Visual system ("Ember")

The full specification is `docs/design-ember.md`; read it before changing how anything looks. At a glance:

- One dark world, no light theme. Tokens in `src/theme/tokens.css`: `coal` page, `slate` dark tile, `slate-2`
  raised things (pills, inputs, the nav bar), `line` hairlines and empty tracks, `chalk` text, `ash` secondary
  text, `bone` light tile (`bone-ink` / `bone-mute` on it), `ember` accent (`ember-ink` on it), `good` / `bad`
  for meaning only (always with a sign or a word), and the pillar colours `body` `skin` `mind` `work` `dopa`
  (always next to the pillar's name). The old Paper names (`paper`, `ink`, `mid`, `faint`, `walnut`, `red`,
  `font-pixel`) are aliases kept for old code; new code uses the names above.
- Three tile roles: `tile` (slate, the default), `tile-bone` (what is read or glanced at: the letter, the
  level; at most two in a viewport), `tile-ember` (the one thing that matters now; its button is
  `variant="onEmber"`, never white text on ember). 28px radius, no borders, no shadows, no gradients.
- Structure: `Tile` (one element) or `SectionHeader` + `Section` (they join into one tile; either alone is a
  tile). Hairlines only between rows. Page gap and tile gap 12px; tile padding 16-18px phone, 20px desktop.
- One ember button per screen at most (`Button` primary, `ButtonLink`). Secondary is `outline` (a slate-2
  pill), tertiary is `text` (chalk, underlined; `.link` for anchors).
- Type roles: `font-display` (Bricolage) for tile titles (17px, 600) and figures (`.figure`, 22/34/56px);
  `font-ui` (Onest) for everything else (15px body, 13px meta); `font-serif` (Newsreader) only for the
  letter (`.letter`, `<span class="drop">`) and long free-text inputs. Sentence case, no all-caps labels.
- Controls: `Bar` / `StatRow` are round (6px pillars, 4px sub-stats; pass `pillar` for its colour); `Chip`
  is a pill (`active` makes it a toggle); inputs are slate-2 fields 44px high; icons are line icons from
  `src/ui/icons.tsx`. Hit targets at least 44px; focus is the 2px ember outline.
- `PixelSprite` only where the art is the content (map regions, the campfire, the sun, badges, the boss);
  integer scales, never CSS transforms.
- Shell: `useShellBar(title, meta)` sets the compact top row. Wrap content in `<Page>` (16px gutter, desktop
  max 800px) or `<Page wide>`. Phones get a floating nav bar that `Page` pads for; desktop gets a left rail.
- Phone first (390x844), then desktop (1280x800). Nothing may hide behind the floating bar; let text flow.
- Copy tone: direct, warm, numbers over adjectives, no exclamation marks, sentence case, no "!" in the UI.
  Empty states invite the next action ("Add your first routine") instead of describing absence.

## Testing

- Pure logic (parser, prompt builders, compiler, game math) gets Vitest tests beside the code (`*.test.ts`).
  Data-layer tests run against `fake-indexeddb` (already in `tests/setup.ts`); create a fresh
  `new ChronicleDB('test-' + Math.random())` per test or `resetAll()` in `beforeEach`.
- Component tests with Testing Library only where logic lives in the component (form validation, paste flow).
- File names: no two source files may differ only by letter case or extension (`Orb.tsx` beside `orb.ts`).
  Windows and macOS read them as one file, and the Windows and iPhone builds then fail their tests while
  Linux passes (`src/app/fileNames.test.ts` guards it).
- `e2e/smoke.spec.ts` must keep passing: fresh install → onboarding, "Try the demo" → Morning shows Day 23,
  every main route renders. Add specs under `e2e/` for your flow if it is user-visible.

## Git

Work on your own branch in your own worktree. Commit in small steps with clear messages. Do not touch
`package.json` dependencies without noting it in your final report (prefer no new dependencies).

## Shared building blocks (use these, do not re-implement)

- `src/lib/parse/sections.ts` — `splitSections(md)`, `section(list, 'BRIEF')`, `bullets(body)`, `pairs(body)`,
  `num(text)`. Headers are normalised (`## Brief`, `**BRIEF**`, `BRIEF:` all → `BRIEF`; aliases like
  `LETTER` → `BRIEF`, `STATE OF ME` → `STATE_OF_ME`). Every parser is built on this.
- `src/lib/prompt/shared.ts` — `GAME_MASTER_PREAMBLE`, `VOICE_RULES`, `section(title, body)`, `joinBlocks`,
  `RULE`, `stripMoney(md)`, `estimateTokens`, `formatTokens`, `MODEL_LABEL`. Every prompt starts with the
  preamble and voice rules, then its own task and reply format, then `---`, then the data (the console prompt is
  the one exception: see "The claude.ai build").
- `src/lib/clipboard.ts` — `copyText`, `readClipboard`, `openClaude`, `downloadText`.
- `src/ui/PromptHandoff.tsx` — the one hand-off UI: Ask Claude (claude.ai build) · Copy prompt (ember, outline
  beside Ask Claude) · "For Haiku. About 9.2k tokens." ·
  Open Claude · Show text · dashed paste box · "Use this reply" (outline). Give it `promptMd`, `model`, and an
  `onReply(replyMd) → {ok, error?, message?}` that parses and saves. Nightly, origin, weekly, skill rank
  and lore all use it, so the loop feels identical everywhere.
- `DayLog` already has `closedAt`, `routineStats`, `statsAppliedAt` for the night flow (see types.ts comments).
- Repository writes are read-modify-write inside one Dexie transaction. `profileRepo.*` locks only the `profile`
  table so it can be nested inside a caller's transaction; the pillar rows are created outside the parent
  transaction when a profile is first made. When you open a transaction, list every table you touch.

## v2 areas (see docs/architecture-v2.md)

```
src/features/now/        Now strip + /now day timeline (timetable, routine windows, plan blocks)
src/features/upcoming/   Coming up: anything with a date (part.ts, tile, /upcoming)
src/features/trackers/   any number over time, with trend and pace (part.ts, tile, /trackers)
src/features/notebook/   pages Claude keeps current (part.ts, tile, /notebook)
src/features/cards/      review cards on a widening schedule (part.ts, tile, /cards)
src/features/journey/    the path: ahead and so far (/journey, home tile)
src/features/programs/   goals with stages: the part and the stage logic
src/features/more/       /more (everything else) and /read (Claude's read as a screen)
src/features/web/        /web mind-web explorer (reads webNodes/webEdges)
src/data/webRepo.ts      the only writer of webNodes/webEdges/people-from-journal (## WEB, ## PEOPLE)
src/lib/schedule/        pure "what is on now / next" logic
src/lib/intake/          pure intake-vs-targets logic
src/data/timetablePresets.ts  built-in timetables (one tap to load)
```

## The claude.ai build

The same app, published as a claude.ai artifact (`npm run artifact`, then publish `dist-artifact/site`). The host
page offers `window.claude.use(name)`; `src/lib/claude/host.ts` wraps it. There the home route is the voice console
instead of Morning, every hand-off has Ask Claude, and the game is saved in the player's Claude account.

- Gate everything on `isHosted()` or on a capability resolving non-null (`getSampler()`, `getHostDb()`,
  `getDictationHub()`...). Every getter resolves null in other builds, so they stay exactly as they are.
- Capabilities declared for the artifact: `sample` (with images), `db`, `user`, `dictation`, `tts`, `desktop`,
  and `mcp` for the connector "Google Calendar" (`list_calendars`, `list_events`, `create_event`,
  `update_event`, `delete_event`). A new one needs a getter in `host.ts` and the declaration updated where the
  artifact is published; a new connector tool must be added to that declaration before the code that calls it.
- Never claim something was saved or sent when a capability is absent or failed. Say the plain state ("Local
  first", "Claude is not on this page", "No microphone in this view") and keep the copy and paste path working.
- The save: `hostSave.ts` keeps the backup file in parts under `data/users/<id>/` and merges it row by row with
  the GitHub sync's three-way merge (`src/lib/sync/merge.ts`); `HostSave.tsx` runs a round when the page opens, a
  few seconds after each change, and when the page is hidden. It is also live: the page listens to the save's
  manifest (`onSnapshot`), and a generation it neither wrote nor merged starts a round, as do the page coming back
  into view and the browser coming back online; with no listener it reads the manifest once a minute while
  visible. Never write the store on a timer, and only when something changed. Its safety rules are in the file's header: rows of
  two different games (profile `me`.createdAt) are never merged, another player's game in the same browser is
  never pushed or merged, and a write that loses a race with another device keeps no base. Anything that replaces
  the local game on purpose (restore a backup, reset, start a new game) runs through `hostReplaceLocal`, so the
  next round writes the local game over the store whole; local changes that take several transactions and must
  not meet a round halfway (seeding the demo) run through `hostPauseRounds`. The API key never goes into the store.
- The voice session is one provider (`VoiceSessionProvider` in `session.tsx`) above the routes, so a talk carries
  across screens. Screens read it with `useVoiceSession()`; do not open a second session.
- Tools (`voiceTools` in `commands.ts`): `log`, `plan`, `propose`, `decide`, `remember`, `look`, `show`,
  `send_night_log`. They write only through repositories, and validate every argument: they arrive unchecked, so
  coerce, range-check and match names (`matchName`) before writing. Written at once (all can be edited later):
  `log` (today's log, or with `day` an earlier day up to 180 days back, quests and promises ticked), `plan` (a day's blocks and its promises), `remember` (the mind
  web). Proposed only, applied after a yes in a later message (`decide`, by number) or Apply: `propose` (routines,
  goals, milestones, targets, timetable, State of Me, `fresh_start`, people, skills, sub-stats). `look` reads;
  `show` moves the screen. Each tool reports what it kept and on which shelf (`log`, `memory`, `people`, `game`,
  `screen`, `plan`).
- Promises: a quest with `by: 'talk'` on the day it is due. Letter quests exclude it everywhere
  (`letterQuests`, `promisesIn`, `promisesOn` in `src/lib/game/quests.ts`); Morning shows them under "Promised"; the
  nightly prompt has its own "Promises" line; a nightly reply keeps them. Old rows have no `by`.
- Start fresh (`fresh.ts`, a `fresh_start` proposal or the More menu): every routine archived with `archivedAt`,
  every active goal parked, `Profile.freshStartAt` set. Nothing is deleted. The console and nightly prompts leave
  out mind-web nodes of retired routines and goals and label an older State of Me (`src/lib/prompt/retired.ts`).
- A new line cuts in: the answer being written is aborted and kept in the talk as cut (`cut` in `session.tsx`); Stop
  and Esc stop the answer, the voice and tonight's letter. Tonight's letter is not cut by a line: the line is held
  (`HELD_NOTICE`) and sent when the letter is in.
- The console prompt (`console.ts`) is Claude speaking as itself, not the game master: it is the one prompt that
  does not start with `GAME_MASTER_PREAMBLE` (it opens with its own instructions, then `VOICE_RULES`).
- Opening the microphone (`DictationHub.start()`) must be called synchronously from the player's click or key
  press, with nothing awaited before it: the platform refuses anything else.
- The platform's own voice does not speak while it listens. With the microphone open (a hands-free conversation,
  or "Hey Claude"), answers are spoken with the browser's own voice (`src/lib/claude/browserVoice.ts`) when that
  works in the page, and shown otherwise; what the microphone hears while that voice speaks is treated as echo
  (`echoDecision` in `wake.ts`). With the microphone closed, answers use the platform's voice. Speech follows the
  streamed answer sentence by sentence (`nextSpeech`, `forSpeech` in `src/lib/claude/voice.ts`).
- "Clear chat" writes a marker into the day's talk note (`clearMarker` in `src/lib/prompt/talk.ts`): `parseTalk`
  returns only what follows the last marker, `parseTalkAll` the whole day. The words stay in the note.
- Tool schemas must not nest deeper than 8 levels: the host refuses the whole request (`depth.test.ts` guards it).
- Goals and routines can carry a life area (`area`, optional; `src/lib/game/areas.ts` derives one when absent).
- **Parts: how a feature gives Claude something to do.** The host allows 8 tools and all are in use, so a
  ninth is refused. A feature outside the console writes ONE file, `src/features/<x>/part.ts`, exporting an
  `AssistantPart` (`src/features/console/partTypes.ts`) and listed in `src/features/console/parts.ts`: fields it
  adds to `log`, `plan` or `remember` with the handlers that read them, kinds for `look`, screens for `show`, a
  clause for a tool's description, lines for "How the tools work", a section of rules, a context block (also
  given to the nightly letter), and examples for the drift test. `commands.ts`, `look.ts`, `queries.ts`, the
  prompt and `tools.test.ts` read the list: a feature never edits them. A part file must not import
  `commands.ts`, `look.ts` or `parts.ts` at run time (`raw.ts` and `match.ts` have the helpers). Each tool schema
  stays under 3,900 bytes and 7 levels; field names are unique across the tool and all parts
  (`parts.test.ts`, `depth.test.ts`, `partsWiring.test.ts`).
- No feature calls the model by itself (not on open, not on a timer): every call spends the player's plan.
  Screens and tiles work with no call.
- Jot (`JOT_MARKER` and friends in `src/lib/prompt/talk.ts`): a line kept in the day's talk with no model call.
  Unfiled jots are his turns after Claude's last answer; they travel with his next real line (and into the first
  message of the next day), and the prompt tells Claude to file them before answering. A call that fails on the
  usage limit offers "Keep it as a jot".
- Proposals waiting for a yes are mirrored in `localStorage` (`pendingStore.ts`) for 3 days and re-validated
  against the game when restored. They are per device.
- Planning evidence: `src/lib/game/capacity.ts` (what gets ticked done, by kind of day and time of day) and
  `src/lib/game/sayDo.ts` (promises kept) feed the prompt; `log.blocks` ticks plan blocks by voice.
- Setup is small on purpose: three anchors and the next two weeks of dates, then at most one new routine a day
  while the newest one holds. Do not bring back an area-by-area interview.
- **Five places** (`src/app/places.ts`): Home, Day (Now, Coming up, Food, Feelings, Morning, Campfire), Journey
  (Path, Goals, Map, Trackers, You, Progress), Brain (Claude's read, Notebook, Cards, People, Mind web), More
  (`/more`, a list of everything else). The shell draws the navigation and, on a screen that belongs to a place, the row of its
  siblings (`HubStrip`). No route changed its path. A new screen goes into a place or into More's list:
  `src/features/more/reachable.test.ts` fails when a route is linked from nowhere. A chip says what its screen
  calls itself.
- Home tiles: one per place, most urgent first. A tile that stands for a place opens it; a quick act (Today,
  Numbers, Pillars, Life areas) opens its sheet. The Journey tile holds the day and the level.
- **Programs**: a milestone with `from` is a stage (from, dueDate, focus, doneAt); a goal with stages is a
  program; `Goal.page` and `Goal.tracker` name its method page and its tracker. All optional fields, no
  migration. Claude builds one with `propose` (`add_goal`, then `add_milestone` per stage) and moves stages with
  `update_milestone` / `remove_milestone`; `src/features/programs/` holds the part (the running stage in every
  prompt, the rules) and the stage logic; the goal editor edits stages. Say "program" and "stage" to the player.
- **Journey** (`src/features/journey/`, `/journey`): reads everything, writes nothing, calls no model. Ahead:
  today, running stages, then dated checkpoints. So far: chapters (a fresh start begins one) and weeks back to
  day 1. Levels of past days are not stored, so the path does not show level-ups.
- Round 5 tables (migration 4), one repository file each: `dated` (`datedRepo.ts`, what is coming up),
  `trackers` + `trackerEntries` (`trackerRepo.ts`), `pages` (`pageRepo.ts`, the notebook), `cards`
  (`cardRepo.ts`). New things are their own rows, never arrays inside `profile` or a day log: the merge between
  devices is last-writer-wins per row.

- **Round 8** (schema 5: `goalNotes`, `checkins`, `calendarLinks`; each feature's notes are in
  `docs/round8/<name>.md`, read the one you touch):
  - Speed (`core.md`): a pace per line (`paceFor`, `paceOptions` in `src/lib/prompt/talk.ts`). Fast and
    Balanced both ask the default tier at low effort (measured on the owner's page: the host's quick tier
    starts later); Fast also gets a shorter history, and a line to log ends after ONE round (`earlyFinish.ts`)
    when the reply streamed first and every write was clean. Deep is Opus. `/speed` measures all three on the
    real page with stub writes: run it before changing a pace. Voice speed and the pause lengths live with the
    voice code.
  - A part can declare a **space** (`PartSpace`): its screens as a place a line is said from, with its own
    rules, a note about what is open, and `pace: 'steady'`. The session reads the route when he speaks.
  - Notes and memory: Claude keeps notebook pages and facts without being asked (`KEEPING` in `console.ts`),
    and never stores a label about him that he did not use.
  - Goals (`src/features/goals/`, `/goals`): what to do, what not to do and Claude's recommendations are
    `goalNotes` rows written through `plan.goalLines`; a goal itself still changes only through `propose`.
  - Food (`src/features/food/`, `/food`): shows the `meals` Claude logs with grams and macros against
    `settings.targets`; `log.mealFixes` corrects a portion and never overwrites numbers he typed.
  - Feelings (`src/features/feelings/`, `/feelings`): check-ins (`checkins`) by tap or `log.checkin`. Nothing
    there is scored, no diagnosis or label appears in copy or rules, and the crisis line (Tele-MANAS 14416,
    112) is fixed wording on the screen and in the part's rules. Do not soften or remove either.
  - Calendar (`src/features/calendar/`, `/calendar`): mirrors plan blocks, timed routines and dated items to
    his Google Calendar through the host's `mcp` capability (declared for "Google Calendar" with five tools).
    Every event ends with `chronicle:<key>`; only such events are ever touched; a day is listed before
    anything is created on it; a write is never repeated blindly. The first call is always his click.

- **Round 9** (`docs/round9/`): the Day screens share one header (`src/features/day/`, `useShellHeader`): the
  date with arrows, the level bar, Today with a ring and XP per routine (`xp.ts`), Next up, Coming up. The
  floating assistant (`VoiceDock*`) opens the one conversation over any screen; it never opens a second session.
- **Round 10** (schema 6: `todos`, `studySubjects`, `studyTopics`, `spends`; notes in `docs/round10/<name>.md`):
  - Brief (`src/features/brief/`, `/brief`): the day's briefing built from stored rows with no model call
    (`build.ts`), read aloud on request, look kind `brief`, and the digest's optional `brief` lines.
  - To-do (`src/features/todos/`, `/todos`): things with no clock time, through `plan.todos` and
    `log.todosDone`. A thing with a date stays in `dated`; never both.
  - Study (`src/features/study/`, `/study`): subjects, exam dates, topics with a level 0 to 3 and minutes,
    through `plan.subjects` and `log.study`; readiness is pure (`readiness.ts`). A level moves only when he says.
  - Money (`src/features/money/`, `/money`, in More): spends through `log.spends`, rupees, never estimated.
    With `settings.excludeMoney` nothing of it reaches a prompt, a look or the digest.

- **Micronutrients and supplements** (schema 8: `supplements`; `src/features/micros/`, pure logic in
  `src/lib/intake/micros.ts`): a portion's `nutrition.micros` (optional, an estimate like the macros) comes with
  `log.meals[].micros` and scales with the portion; a supplement is a row (name, slot `am`/`pm`/`both`, dose,
  what one dose holds) written through `plan.supplements`, archived and never deleted, and it counts on a day
  only when that day's supplement check is ticked (`readMicroDay`). Tool names carry the unit (`vitd_mcg`); the
  21 nutrients, the label daily values and the upper limits live in one table (`MICROS`). A limit that applies to
  supplements only (magnesium, niacin, folate, vitamin E) is compared with the supplement part alone. His own
  targets are `settings.microTargets` (`plan.microTargets`). The tiles sit on `/food`. Copy and rules never tell
  him to start, stop or change a dose; past an upper limit they say so once and point to a doctor or pharmacist.
  Do not soften that or change a reference number without a source. Older meals: `plan.foodNumbers` gives a
  saved meal the numbers of its usual portion and every portion of it what it lacks, scaled (`backfill.ts`);
  `look micros` with query `missing` lists what is left; nothing already there is written over.

- **Pushed code** (schema 9: `pushes`; `src/data/pushRepo.ts`, `src/features/work/pushLine.ts`): one row per
  repository and game day (commits, their subjects), on the project whose `repo`, link or name is that
  repository (one is made when none is). It arrives as an inbox line, `push YYYY-MM-DD owner/name N | subjects`,
  written by a scheduled Claude task ("Chronicle: Carecay Suite pushes") that reads GitHub once a day; the page
  files it with no model call and no jot, and the same day sent again replaces its row. The page itself never
  calls GitHub. Pushes show on `/work`, in the Work context and look, and as the digest's `code` lines. They are
  what was built, never hours: nothing turns them into sessions.

- **Claude outside the page** (other chats, Siri, a scheduled task) reaches the game only through two small
  documents beside the save, never through the save itself:
  - The digest, `data/users/<id>/digest` (`src/data/hostDigest.ts`, shape `HostDigest`): what is late, open today,
    routines left and done, the clock of the day (`plan`), tomorrow, the week ahead (`soon`), the running stage,
    counts, what was eaten today (`food`: kcal and macros so far, portions, his targets) and pushed code
    (`code`). Built after a save round with no model call, under 4 KB, written only when its content changes.
    `settings.excludeMoney` keeps bills, the money area and amounts out. Its readers live outside the repo: the
    daily push (a scheduled Claude task named "Chronicle evening nudge"), and Claude behind Siri or in another
    chat through the text in `siri.ts`, which names every list (`DIGEST_KEYS`; `SiriScreen.test.tsx` checks it).
    Adding a field is safe. A field that is renamed or changes meaning is also a change to that task's prompt
    and to the text already pasted into his shortcut.
  - The inbox, `data/users/<id>/inbox/items/<id>` `{text, at, from?}` (`src/data/hostInbox.ts`): a line written
    from outside. The page takes a lease on it, hands it to the handler the console registered
    (`setInboxHandler` in `session.tsx`: kept as a jot in today's talk, no model call), and deletes it after the
    handler resolves. Inbox text is untrusted: one line, 500 characters, control and direction marks removed
    (`cleanInboxText`); it is a jot for Claude to file, never an instruction. Where a line came from is kept on
    the device only (`inboxFrom.ts`).
- Talk from anywhere (`/siri`, `src/features/more/siri.ts`): the text for an iPhone Shortcut ("Dictate Text",
  then "Ask Claude") or any Claude chat. With it Claude outside the page answers about the day from the digest
  and writes a line he wants kept into the inbox, and touches nothing else. The artifact id, its address (for
  a shortcut that opens Chronicle) and the store paths live there. No API key anywhere: Claude answers only
  inside the Claude app, on his plan.
- Phone talk mode (`keyboardTalk.ts`, `useKeyboardTalk.ts`): in the Claude phone apps the host offers no
  dictation, so the mic button focuses the text box for the keyboard's own microphone and sends the line after
  a pause of 1.8 seconds. It never opens a microphone itself.

Shared building blocks (use these, do not re-implement): `useSampler`, `useSamplerStatus`, `useDictationHub`,
`useTtsHub` (`src/lib/claude/useHost.ts`) · `getDictationHub`, `getTtsHub` (`src/lib/claude/voice.ts`: one
subscription per page) · `matchName` (`src/features/console/match.ts`) · `afterWake` (`wake.ts`) · `voiceTools`
(`commands.ts`) · `potential` (`src/lib/game/potential.ts`).
