# Round 9: day (his design on the Day place)

## What it is
- Header of the Day place (`src/features/day/DayHeader.tsx`), drawn by `Shell` on every screen of the Day place
  in place of the title row. `useShellHeader(node)` in `shellContext.tsx` lets any screen put its own node there
  (a stable setter context, so the caller is not redrawn when the header changes).
- The day in view lives in the URL: `/now/:date` (route `now/*`) and `/food/:date` (`dayRoute.ts`). Now goes 14 days ahead, Food
  stops at today. Other Day screens draw no arrows and show today. Food's own arrows are gone.
- Right side: "Day N · Level L" (same source as Home's Journey tile: `useDayAndLevel`, level = floor), "cur / span
  XP" and a bar. "..." is Home's `MoreMenu` (only where Claude is on the page; it got an optional `buttonClass`),
  the avatar links to `/you`, as on Home.
- `/now` page: `TodayCard` (ring, rows, week bars), `NextUp`, `ComingUp`, `GoalsTile`, then "The day's clock"
  (`now/DayClock.tsx`, the old Now screen body, minus its own day buttons and its scroll-to-now).
  A past day hides Next up and Coming up and links "Edit this day" (`/edit/day/:date`).

## XP
- `XP_PER_POINT = 100` (`xp.ts`). Header: `progressToNextLevel(player points)` as whole XP.
- A done routine's "+N XP" is `weight * 100 / (4 sub-stats * 5 pillars)` = 5 x weight: the weight goes to one
  sub-stat in full, a pillar is the mean of 4, the player the mean of 5. `xp.test.ts` ticks, closes the night
  (`sendNight`) and checks the player's points moved by exactly that.
- The number is the GAIN of a done routine. A skipped routine still costs half its weight, and a pillar loses at
  most 5 a night, so the net change of a whole night can differ (when a pillar is at that floor a tick can add
  less). The row says what ticking earns, not what the night nets. Points land when the night closes, not on tick.

## Do not break
- Rows share Home's reads (`useRoutinesForDate`, `useRecentDays`, `useTileItems`, `useTodayQuests`) and writes
  (`routineLogRepo.set` + `rescoreNight` on a closed night, `datedRepo.setDone`, `setQuestDone`).
- Today is the game day (4 AM rollover): "Next up" counts minutes with `gameMinute`, so 00:50 is still yesterday.
- Next up skips breaks; the button needs `useVoiceSession()` non-null and sends "Plan my day.", "Plan my
  tomorrow." (after 20:00 or when today's blocks are over) or "Plan <Weekday, D Month>." for a day ahead.
- Screenshots: `docs/round9/day-desktop-1440x900.png`, `day-phone-390x844.png` (demo world).
