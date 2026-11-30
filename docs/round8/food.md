# Food (round 8)

**What it is.** A place that shows the food Claude logs from talk, lets him fix a line by hand, and guides.
Nothing on it calls the model; the one "Ask Claude what to eat" button sends a line through the session.

**Screens.** `/food` (today) and `/food/:date` (earlier days only; today or later redirects to `/food`):
- the day against `settings.targets` (kcal, protein, carbs, fat): eaten, target, left or over, thin bar;
  no target: eaten alone and "Tell Claude your targets."; portions without calories are counted;
- portions by slot in the order eaten (createdAt), each opens `PortionSheet`: grams rescale the other
  numbers (`scaleNutrition`), any number can be typed over, saving writes `nutritionFrom: 'you'`; Remove
  shows an Undo row (`mealWrites.restoreMeal` puts the same row back, same id);
- "What fits now" (today only, needs a kcal target and saved foods): up to three of his saved foods whose
  usual portion fits the calories left, most protein per kcal first (`lib/day.ts` `fitting`);
- "Last 7 days" ending at the shown day, with averages over logged days only; link to `/vault/meals`.
`FoodTile` (home, `tile`): calories and protein against targets and portions logged; with nothing logged it
shows "Tell Claude what you ate." only when `useVoiceSession()?.online`, otherwise renders null.

**Data.** Reads `meals`, `foods`, `profile.settings.targets`. Writes only `mealRepo.setNutrition/setCount/remove`
and `restoreMeal` (a `db.meals.put` in `src/features/food/mealWrites.ts`, the one direct write). No migration.

**Part (`part.ts`).** `log` field `mealFixes` [{name, slot, date, grams, count, kcal, proteinG, carbsG, fatG,
remove}] (schema is a plain array of objects, about 50 bytes). Finds the portion with `matchName` on the food's
name; `slot` settles two equal names, `date` (default today, never ahead) reaches a past day. `remove` wins;
given numbers replace only the numbers named; grams alone rescales; count alone rescales when the portion had a
count. Numbers with `nutritionFrom: 'you'` are never changed by it (remove is allowed). Source becomes 'claude'.
`look` kind `food`: `query` (saved foods and usual portion), `from`/`to` (per day, max 31 days, averages),
else `date` (default today). `context()` "## Food today" (undefined with no meals ever and no targets).
`space` `/food`: rules plus a `note` naming the day on screen when it is not today. Screen word `food`.

**Do not break.**
- `meals` logging stays in the console's `log` (`commands.ts`); `mealFixes` must not add a second meal.
- The 600 / 500 / 900 character budgets and the 450-byte schema budget are asserted in `part.test.ts`.
- Averages skip days with no calories (a day not logged is not a day of eating nothing).
- Delete and undo rely on merge semantics: a restored row gets a new `updatedAt` so it beats the delete.
