# Chronicle

Your real life, kept like a game. Five pillars (Body, Skin, Mind, Work, Dopamine), each with four sub-stats.
Routines with real upsides and real costs. Goals on a map. A tree of people that fades when you go quiet.
Skills ranked 1 to 100. And every night, a thirty-minute Campfire log that becomes a letter waiting for you
in the morning, written by a game master who has read everything you ever told it.

The game master is Claude. Chronicle builds the prompt from layered memory (a State of Me, the last 14 nights,
month digests, tonight), you copy it, paste it into Claude, and paste the reply back. The app parses the reply
into the morning letter, three quests, stat changes, warnings, an insight and a lesson. Every prompt/reply pair
is kept as a dataset so a local model can take over later.

Everything lives on your device (IndexedDB). Nothing leaves it except what you copy yourself. The claude.ai
build below is the one exception you opt into: it asks Claude directly and keeps the game in your Claude account.

## Run it

```
npm install
npm run dev          # http://localhost:5173
```

```
npm run typecheck    # tsc, strict
npm test             # vitest (parser, prompt builders, compiler, game math, data layer)
npm run build        # typecheck + production PWA build into dist/
npm run e2e          # playwright against `vite preview` on :4173 (run build first)
```

`dist/` is a static site. Host it anywhere (GitHub Pages, Netlify, a `python -m http.server`). Open it on a
phone and use *Add to Home Screen* to install it: it works offline after the first load.

## Windows app

Download `Chronicle-Setup-<version>.exe` from the latest release and run it (Windows SmartScreen warns because
the installer is unsigned: *More info*, then *Run anyway*). It installs for your user only, adds Desktop and
Start menu shortcuts, and keeps your data in `%APPDATA%\Chronicle`. Every push to `main` publishes a new
version; the app downloads it in the background and offers to restart.

## One game on every device

Every build (Windows app, iPhone app, the site at https://jaineel1.github.io/Chronical/) can carry the same
game: open **Vault → Sync**, enter your private data repo (`owner/chronicle-data`) and a fine-grained token
with *Contents: read and write* on that repo only, and choose which side to keep. From then on each device
merges with the repo when it opens and when it goes to the background. The token stays on the device; it is
never written into the site, a backup or the repo.

## The claude.ai build

The same app, published as a claude.ai artifact and opened inside Claude. What it adds:

- **One tap to Claude.** Every hand-off (origin, nightly, weekly, monthly, skill rank, lore) has *Ask Claude*:
  the prompt goes to Claude on your account and the reply is read straight back. *Copy the prompt instead* still works.
- **A conversation with Claude** is the home screen, beside tiles of the day (now and next, level, today's
  routines, pillars, numbers, promises and quests, what Claude knows). Say or type anything; Claude (Opus) answers
  with the whole game in view. Today's log, the mind web, the day plan and your promises are written at once;
  changes to the game itself (routines, goals, timetable, targets, State of Me, skills and sub-stats, new people,
  starting fresh) wait for your yes. *Speak* (or Space) opens the microphone for one thing; a pause sends it.
  A new line cuts in on an answer; *Stop* or Esc stops it.
- **"Hey Claude".** The microphone stays open (up to 60 minutes while the page is in view) and only what follows
  the phrase is taken. Answers in this mode are shown, not spoken: the platform does not speak while it listens.
- **The save in your Claude account.** The game is kept in your private part of the artifact's store and comes
  back on any device you open it on. The API key is never written there.

Where voice works: dictation exists only in Chromium tabs and the Claude desktop app. Not in Safari, Firefox or
the Claude mobile apps; there, type instead. Everything else works in every browser.

To move a game between this page and the standalone apps, use Vault, Data, *Copy backup* on one side and *Paste a
backup* on the other; update the standalone build to this version first.

Publish it:

```
npm run artifact     # build, then write dist-artifact/site/
```

Publish `dist-artifact/site` as an artifact with six capabilities: `sample`, `db`, `user`, `dictation`, `tts`,
`desktop`. The first time, bring in a backup file from the welcome screen and allow Claude when asked. See
[docs/claude-build.md](docs/claude-build.md) for the owner's guide.

## Night 1

See [docs/night-1.md](docs/night-1.md) for the first evening: onboarding, the origin prompt, the first Campfire,
and what to expect the next morning. The short version:

1. Open the app, answer the Origin Sheet (118 questions, about 35 minutes, resumable).
2. Copy the origin prompt into Claude (Sonnet), paste the reply back. You get a State of Me, a first set of
   routines, skills and goals to accept or edit, and your first morning letter.
3. Tonight: Campfire. Tick routines, enter the numbers, meals, one line about the day, three questions.
   *Send tonight's log* copies the nightly prompt (Haiku is enough). Paste the reply back.
4. Tomorrow: the Morning screen has the letter, three quests, stat deltas and any warnings.

Prefer to look around first? *Try the demo first* on the welcome screen seeds a believable Day 23.

## Project layout

See [ARCHITECTURE.md](ARCHITECTURE.md). In one paragraph: `src/app` is the shell and router, `src/ui` the
Ember design system (tokens, primitives, line icons, pixel sprites, the copy→paste hand-off component; see
[docs/design-ember.md](docs/design-ember.md)), `src/data` the
Dexie schema, repositories and live hooks, `src/lib` the pure logic (game math, prompt builders, parsers,
the Origin Sheet compiler, dates), and `src/features/*` one folder per screen.

## Status

v1 is the web app: all seven screens (Onboarding, Morning, Campfire, You, Map, People, Vault) plus the editors,
the paste loop with six prompt kinds (origin, nightly, weekly, monthly, skill rank, lore), the demo world,
JSON backups and the JSONL dataset export. The Windows app, the iPhone build and GitHub sync carry the same game.
The claude.ai build adds one-tap Claude on every hand-off, the conversation home screen with "Hey Claude", and the
save in the Claude account; every other build is unchanged. 650+ unit tests and a Playwright suite that plays Night 1
end to end on phone and desktop. Pushing to `main` deploys to GitHub Pages (`.github/workflows/pages.yml`; turn on
*Settings → Pages → Source: GitHub Actions* once).
Later phases (see the spec): money, health sync, wardrobe, and a local model fine-tuned on your own
prompt/reply pairs.
