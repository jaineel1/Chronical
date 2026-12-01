/**
 * Screen time: what a Screen Time screenshot (or a number he says) becomes. The total is the day's
 * `screenMin` (the built-in "Screen time" tracker reads it); each app he names is a tracker of its own
 * ("Instagram"), minutes a day, lower is better, one reading a day (a second screenshot of the same day
 * replaces it). No table of its own, no model call.
 */
import { dayLogRepo } from '@/data/repo';
import { db } from '@/data/db';
import { pageRepo } from '@/data/pageRepo';
import { TRACKER_NAME_CHARS, trackerRepo } from '@/data/trackerRepo';
import type { PartRun } from '@/features/console/partTypes';
import { builtinFor } from '@/features/trackers/lib/load';
import { dayKeyOf, given, list, obj, ranged, str, type Raw } from '@/features/console/raw';
import { addDays, daysBetween } from '@/lib/dates';
import { screenText } from './checks';

export const INSTAGRAM = 'Instagram';
export const PICKUPS = 'Phone pickups';
/** Apps one call may carry. */
export const APPS_MAX = 6;
/** How far back a screenshot may be filed. */
export const PHONE_BACK_DAYS = 7;

export const TIPS_TITLE = 'Phone and Instagram: what works';
export const TIPS_BODY = `Things that cut phone and Instagram time. Try one at a time; keep what works and note it here.

- An app limit on Instagram with a Screen Time passcode someone else holds.
- Grayscale after 21:00 (Accessibility, Colour Filters, on a Shortcuts automation).
- Log out after each use, so opening it costs a password.
- Instagram off the home screen: search to open it.
- A Shortcuts automation: when Instagram opens, wait 10 seconds and ask "why now?".
- The phone charges outside the bedroom.
- One fixed 20-minute window for social apps a day.

What worked for me:
`;

const dayName = (d: string, today: string) => (d === today ? 'today' : d === addDays(today, -1) ? 'yesterday' : d);

/** Keep one reading a day: replace that day's reading when there is one. */
async function putDaily(name: string, unit: string, date: string, value: number): Promise<boolean> {
  const { tracker } = await trackerRepo.ensure({ name, unit, better: 'down', area: 'attention' });
  if (tracker.archivedAt) await trackerRepo.restore(tracker.id);
  const there = await trackerRepo.latestOn(tracker.id, date);
  if (there) {
    if (there.value === value) return false;
    await trackerRepo.updateEntry(there.id, { value });
  } else await trackerRepo.addEntry(tracker.id, { date, value });
  return true;
}

/** The tips page, made on the first screen-time reading when no page (archived or not) has its title. */
export async function seedTipsPage(): Promise<boolean> {
  if (await pageRepo.byTitle(TIPS_TITLE)) return false;
  await pageRepo.save({ title: TIPS_TITLE, body: TIPS_BODY, summary: 'Ways to cut phone and Instagram time, and which worked.', area: 'attention', by: 'claude' });
  return true;
}

/** `log.phoneUse`: {date, totalMin, apps [{name, min}], pickups}. */
export async function runPhoneUse(input: Raw, run: PartRun): Promise<void> {
  if (!given(input.phoneUse)) return;
  const p = obj(input.phoneUse);
  if (!p) {
    run.problem('phoneUse is an object with totalMin, apps and pickups; nothing was kept.');
    return;
  }
  let date = run.date;
  if (given(p.date)) {
    const d = dayKeyOf(p.date, run.date);
    if (!d || d > run.date || daysBetween(d, run.date) > PHONE_BACK_DAYS) {
      run.problem(`phoneUse date is today, yesterday or a YYYY-MM-DD in the last ${PHONE_BACK_DAYS} days; ${String(p.date)} was not filed.`);
      return;
    }
    date = d;
  }
  const when = dayName(date, run.date);
  let wrote = false;
  if (given(p.totalMin)) {
    const t = ranged(p.totalMin, 0, 1440);
    if (t === undefined) run.problem(`totalMin is minutes from 0 to 1440; ${String(p.totalMin)} was not kept.`);
    else {
      await dayLogRepo.update(date, { screenMin: Math.round(t) });
      run.keep(`Screen time ${screenText(Math.round(t))} ${when}`);
      wrote = true;
    }
  }
  if (given(p.apps)) {
    const apps = list(Array.isArray(p.apps) ? p.apps : [p.apps]);
    if (apps.length > APPS_MAX) run.problem(`Only ${APPS_MAX} apps a call; the rest were skipped.`);
    for (const a of apps.slice(0, APPS_MAX)) {
      const name = str(a.name, TRACKER_NAME_CHARS);
      const min = ranged(a.min, 0, 1440);
      if (!name || min === undefined) {
        run.problem(`An app needs a name and min (0 to 1440); ${name ?? 'one'} was not kept.`);
        continue;
      }
      if (builtinFor(name)) {
        run.problem(`${name} is the day's total: send it as totalMin.`);
        continue;
      }
      const shown = /^insta(gram)?$/i.test(name.trim()) ? INSTAGRAM : name;
      await putDaily(shown, 'min', date, Math.round(min));
      run.keep(`${shown} ${screenText(Math.round(min))} ${when}`);
      wrote = true;
    }
  }
  if (given(p.pickups)) {
    const n = ranged(p.pickups, 0, 2000);
    if (n === undefined) run.problem(`pickups is a count; ${String(p.pickups)} was not kept.`);
    else {
      await putDaily(PICKUPS, '', date, Math.round(n));
      run.keep(`${Math.round(n)} pickups ${when}`);
      wrote = true;
    }
  }
  if (wrote && (await seedTipsPage())) run.keep(`Notebook page "${TIPS_TITLE}"`);
}

interface Series {
  yesterday?: number;
  avg?: number;
  days: number;
}

function series(rows: { date: string; value: number }[], today: string): Series {
  const from = addDays(today, -7);
  const yesterday = addDays(today, -1);
  const byDay = new Map<string, number>();
  for (const r of rows) if (r.date >= from && r.date <= yesterday) byDay.set(r.date, r.value);
  const vals = [...byDay.values()];
  return { yesterday: byDay.get(yesterday), avg: vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : undefined, days: vals.length };
}

function seriesLine(name: string, s: Series): string | undefined {
  if (!s.days) return undefined;
  const y = s.yesterday === undefined ? 'yesterday not sent' : `yesterday ${screenText(s.yesterday)}`;
  return `${name}: ${y}, 7-day average ${screenText(Math.round(s.avg ?? 0))} (${s.days} day${s.days === 1 ? '' : 's'}).`;
}

/** "Screen time: yesterday 5 h 10 min, 7-day average 4 h 30 min (6 days)." and the same for Instagram. */
export async function phoneLines(today: string): Promise<string[]> {
  const logs = await db.dayLogs.where('date').between(addDays(today, -7), addDays(today, -1), true, true).toArray();
  const total = logs.filter((l) => typeof l.screenMin === 'number').map((l) => ({ date: l.date, value: l.screenMin as number }));
  const lines = [seriesLine('Screen time', series(total, today))];
  const insta = await trackerRepo.byName(INSTAGRAM);
  if (insta && !insta.archivedAt) {
    const rows = await trackerRepo.entries(insta.id, { from: addDays(today, -7), to: addDays(today, -1) });
    lines.push(seriesLine(INSTAGRAM, series(rows, today)));
  }
  return lines.filter((l): l is string => !!l);
}
