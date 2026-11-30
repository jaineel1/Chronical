# Round 10: todo (a to-do list he fills by talking)

## What it is
- `/todos` (chip "To-do", last in the Day strip): open to-dos with no clock time. Late ones first (any list),
  then one tile per list in his words, no list last; tick to finish; tap a line to edit it in place (text, by
  day, list, must / normal / whenever; Enter saves, Escape cancels); Remove with Undo; one field to add by hand
  (the ember Add); "Tell Claude what needs doing" opens the talk where Claude is on the page; a quiet
  "Done this week" (Monday on, untick brings one back). No model call anywhere.
- Home: no tile and no count, as the brief asked.

## Data
- `src/data/todoRepo.ts` writes `todos` (schema 6, no new field): `add` (dedupes on the words among OPEN ones and
  returns `{todo, added}`), `setDone`, `setText`, `setDue`, `setList`, `setPriority`, `remove` (returns the row),
  `restore` (undo), `open()` (most urgent: due first, then priority, then oldest), `doneSince(day)` (game day,
  rollover aware), `done(limit)`. Lists are lower case, at most 24 characters; priority 1 to 3, absent means 2.
- Demo: five rows in `seedDemo` (errands and college; one 2 days late; one done today).

## Part (`src/features/todos/part.ts`, last in `PARTS`)
- `plan.todos` [{text, due, list, priority}] adds; an open twin gets the new due, list or priority instead of a
  copy; text that matches an open Coming up item is refused ("never both"). `log.todosDone` ticks by `matchName`;
  two equal matches are reported, not guessed. At most 20 entries a call. Schema about 250 bytes in all.
- `look todos` (query 'all' for older done ones), `show todos`, context "## To-do" (counts, lists, the 5 most
  urgent; undefined when nothing is open), space `/todos` with a note of counts by list.
- `excludeMoney`: money lines in to-do text are left out of the context and the look.
- No `describe.plan` clause: `partsWiring.test.ts` expects the plan description to end with Coming up's clause.

## Shared files touched (added lines only)
`App.tsx` (route), `places.ts` (chip) with its tests `places.test.ts` and `HubStrip.test.tsx` (expected chip
lists), `parts.ts` (registered), `seed.ts` (demo rows).

Tests: `src/data/todoRepo.test.ts`, `src/features/todos/*.test.ts(x)`, `e2e/todos.spec.ts`.
