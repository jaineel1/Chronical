# Round 10: money

What he spent or got, by talking. Claude keeps a line per amount; `/money` shows the month and lets him fix a line.

## Data
- Table `spends` (schema 6, already in place). Repository `src/data/spendRepo.ts`: `add`, `update`, `remove`
  (returns the row) + `restore` (undo), `forDay`, `between(from, to)`, `monthTotals(month)`; pure helpers
  `cleanAmount` (rupees, above 0, at most 10,000,000, `₹` and commas read), `cleanCategory` (lower case),
  `monthRange`, `shiftMonth`, `totalsOf`. Lines without a category total under "other".
- `Settings.monthBudget?: number` (optional, no migration; every reader handles undefined). Set on the screen;
  `propose` was not touched (commands.ts is not ours).
- Demo: 12 lines over the last 10 days in `seedDemo()` (food, fuel, gym, software out; one client payment in).

## The part (`src/features/money/part.ts`)
- `log.spends`: array of {amount, text, category, kind out|in, date}. Bad amounts, unreadable or future dates are
  refused line by line with a problem; an unknown kind is read as out and reported. The same line sent again
  within 15 minutes is "Already kept". At most 20 lines a call. Schema about 300 bytes.
- `look` kind `money`: lines and totals from/to (default this month), budget left when a whole month is read.
- `context()`: one line, this month out, in, top three categories, budget left/over; undefined when the month
  is empty.
- Space `/money` with a note naming the month open. Rules: a number only when he says one, never an estimate,
  no advice on investments, trading, stocks or loans.
- Private: with `settings.excludeMoney` the context is undefined, the look returns "Money is kept out of
  prompts.", and the space note carries no figures. Nothing of this feature goes into the digest.

## Screen (`/money`, `/money/YYYY-MM`)
- More list, "The day" group. Bone tile with month arrows, went out, came in, left of (or over) budget, and the
  budget line. "Tell Claude what you spent" (the ember button, claude.ai build) opens the talk with openers;
  elsewhere "Add a line" is the primary. Categories as plain bars with amounts. Days latest first, each line
  editable in place (`LineForm`: amount, day, out/in, category, text; Enter saves, Escape cancels), remove with
  an 8 second undo. Rupees with `Intl.NumberFormat('en-IN')`.

## Do not break
- Amount bounds live in `cleanAmount`; the part, the repo and the form all go through it.
- The month in the path is how the space note knows what is open.
