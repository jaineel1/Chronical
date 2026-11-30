# Goals (round 8)

## What it is
A place that IS a goal: where it stands, what he does for it, what he keeps away from, and what Claude
recommends. Filled in by talking; every line can also be typed, retired or closed by hand. No model call
on any screen.

## Screens (`src/features/goals/`)
- `/goals` (`GoalList`): active goals (title, pillar, "in 74 days", stage "2 of 3" or milestones done of
  total with a bar, open recommendations), then parked and done folded. Empty state invites; a talk button
  shows only when `useVoiceSession()?.online`.
- `/goals/:id` (`GoalDetail`): head, "Where it stands" (stages as a path, milestones with bars, tracker
  reading and notebook page as links), Do, Do not (retire with undo, type a line), "Claude recommends"
  (Done, Not for me, Earlier folded with Bring back). One ember button, "Talk about this goal", sends `talkLine(title)`.
- `GoalsTile` (home): up to three active goals, next open recommendation or stage end; null with none.

## Data
Reads `goals`, `milestones`, `goalNotes`, trackers (via `resolveTracker`) and `pages`. Writes only
`goalNotes` through `goalNoteRepo` (unchanged). No migration, no new field.

## The part (`part.ts`)
- `plan.goalLines` [{goal, do, dont, advice, close, taken}]: at most 6 goals a call, 5 lines per list, 200 chars.
  `do`/`dont` are from 'you', `advice` from 'claude'. `close` drops a line of any kind, `taken` marks advice
  done; both match open lines by words (ties are a problem). Order inside an entry: close, taken, do, dont, advice.
  A line already open is a problem, not a second row. Advice he did or turned down is never re-added (a
  problem says so); a closed do or do-not line reopens through the repo.
- `look goalnotes`: with `name` one goal's open lines and last 5 closed advice; without, one line per active goal.
- `context()`: "## Goals: what is settled", at most 6 goals with open lines, 900 characters.
- `space`: `/goals`, steady pace; `note()` gives the goal on screen in about ten lines, or the active titles.
- Show word is `goals_page` (not `goals`: core already uses `goals` for `/edit/goals`; `parts.test.ts` refuses reuse).

## Shared edit
`src/features/console/look.ts`: one import and one call in `lookGoal` appending `goalLinesText(g)` from
`goals/text.ts` (imports nothing from the console).

## Do not break
- Budgets: fields < 450 bytes, rules <= 600, toolNotes <= 500, space.rules <= 900 (`part.test.ts` checks).
- Repo lines are one row each; never fold them into the goal.
- `part.ts` must not import console run-time modules.
