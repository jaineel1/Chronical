/**
 * The coming-up list as text and as groups: what `look` horizon returns, the prompt's block, the
 * screen's sections and the home tile's rows. Pure: callers read the rows and pass them in.
 */
import { isOpen } from '@/data/datedRepo';
import type { DatedItem } from '@/data/types';
import { addDays, daysBetween } from '@/lib/dates';
import { dayShort, hoursOf, hoursText, lateWords, monthLabel, weekLabel, weekStart, whenWords } from './when';

/** A promise said to Claude (a `by: 'talk'` quest), on the day whose log holds it. */
export interface PromiseRow {
  date: string;
  id: string;
  text: string;
  done: boolean;
}

/** Days the default horizon looks ahead, and the most a range may span. */
export const HORIZON_DAYS = 21;
export const RANGE_CAP_DAYS = 120;

/** Amounts out of a line, for a profile that keeps money out of prompts. */
export function withoutAmounts(text: string): string {
  // The unit takes its own leading space with it, so an amount with no unit leaves the next word's space alone.
  return text
    .replace(/(₹|\$|€|£|\brs\.?|\binr\b|\busd\b)\s?\d[\d,]*(?:\.\d+)?(?:\s*(?:k|lakh|lakhs|crore|cr|m)\b)?/gi, '[amount]')
    .replace(/\b\d[\d,]*\s?(rupees?|rs)\b/gi, '[amount]');
}

interface LineOpts {
  today: string;
  money: boolean;
}

/** One item for Claude: "Mon 7 Dec 09:30, exam: OS mid-sem, 18 h left, with Rao". */
export function itemLine(i: DatedItem, o: LineOpts): string {
  const when = `${dayShort(i.date)}${i.time ? ` ${i.time}` : ''}`;
  const late = isOpen(i) && i.date < o.today ? ` (${lateWords(daysBetween(i.date, o.today))})` : '';
  const text = o.money ? i.text : withoutAmounts(i.text);
  const bits = [i.hoursLeft !== undefined ? `${hoursText(i.hoursLeft)} left` : undefined, i.person ? `with ${i.person}` : undefined, i.doneAt ? 'done' : i.droppedAt ? 'dropped' : undefined];
  return `- ${when}${late}, ${i.kind}: ${text}${bits.filter(Boolean).map((b) => `, ${b}`).join('')}`;
}

function promiseLine(p: PromiseRow, o: LineOpts): string {
  const late = !p.done && p.date < o.today ? ` (${lateWords(daysBetween(p.date, o.today))})` : '';
  return `- ${dayShort(p.date)}${late}, promised: ${o.money ? p.text : withoutAmounts(p.text)}${p.done ? ', done' : ''}`;
}

/**
 * The text of `look` horizon. With no range: what is late, then today and the next 21 days. With a
 * range: that range only. Grouped by week, each week ending with the hours of work it holds.
 */
export function horizonText(input: {
  items: readonly DatedItem[];
  promises: readonly PromiseRow[];
  today: string;
  from?: string;
  to?: string;
  all?: boolean;
  money?: boolean;
}): string {
  const { today } = input;
  const ranged = !!(input.from || input.to);
  const from = input.from ?? today;
  const to = input.to ?? addDays(from, HORIZON_DAYS);
  const o: LineOpts = { today, money: input.money ?? true };
  const shown = (i: DatedItem) => input.all || isOpen(i);
  const out: string[] = [`Coming up, ${dayShort(from)} to ${dayShort(to)}${input.all ? ', done and dropped included' : ''}:`];

  if (!ranged) {
    const late = input.items.filter((i) => isOpen(i) && i.date < today);
    const latePromises = input.promises.filter((p) => !p.done && p.date < today);
    if (late.length || latePromises.length) {
      out.push('', 'Late');
      for (const i of late) out.push(itemLine(i, o));
      for (const p of latePromises) out.push(promiseLine(p, o));
      const h = hoursOf(late);
      if (h) out.push(`Hours of work late: ${hoursText(h)}`);
    }
  }

  const items = input.items.filter((i) => i.date >= from && i.date <= to && shown(i));
  const promises = input.promises.filter((p) => p.date >= from && p.date <= to && (input.all || !p.done || p.date === today));
  const weeks = new Map<string, { items: DatedItem[]; promises: PromiseRow[] }>();
  const week = (key: string) => {
    const k = weekStart(key);
    const w = weeks.get(k) ?? { items: [], promises: [] };
    weeks.set(k, w);
    return w;
  };
  for (const i of items) week(i.date).items.push(i);
  for (const p of promises) week(p.date).promises.push(p);
  for (const [monday, w] of [...weeks].sort((a, b) => a[0].localeCompare(b[0]))) {
    const label = monday < weekStart(today) ? `Week of ${dayShort(monday).slice(4)}` : weekLabel(monday, today);
    out.push('', label);
    const lines = [...w.items.map((i) => ({ date: i.date, time: i.time ?? '99:99', line: itemLine(i, o) })), ...w.promises.map((p) => ({ date: p.date, time: '99:99', line: promiseLine(p, o) }))];
    lines.sort((a, b) => a.date.localeCompare(b.date) || a.time.localeCompare(b.time));
    for (const l of lines) out.push(l.line);
    out.push(`Hours of work this week: ${hoursText(hoursOf(w.items.filter(isOpen)))}`);
  }
  if (out.length === 1) out.push(ranged ? 'Nothing in this range.' : 'Nothing late and nothing in the next 21 days.');
  return out.join('\n');
}

export const CONTEXT_LATE = 5;
export const CONTEXT_AHEAD = 12;

/** The prompt's "## Coming up" block, from the open items. Undefined when nothing is open. */
export function contextText(open: readonly DatedItem[], today: string, money = true): string | undefined {
  const items = open.filter(isOpen);
  if (!items.length) return undefined;
  const o: LineOpts = { today, money };
  const late = items.filter((i) => i.date < today);
  const end = addDays(today, HORIZON_DAYS);
  const ahead = items.filter((i) => i.date >= today && i.date <= end);
  const later = items.filter((i) => i.date > end);
  const out = ['## Coming up'];
  if (late.length) {
    out.push('Late:');
    out.push(...late.slice(0, CONTEXT_LATE).map((i) => itemLine(i, o)));
    if (late.length > CONTEXT_LATE) out.push(`and ${late.length - CONTEXT_LATE} more late`);
  }
  out.push(`Next ${HORIZON_DAYS} days:`);
  if (ahead.length) {
    out.push(...ahead.slice(0, CONTEXT_AHEAD).map((i) => itemLine(i, o)));
    if (ahead.length > CONTEXT_AHEAD) out.push(`and ${ahead.length - CONTEXT_AHEAD} more`);
  } else out.push('nothing');
  if (later.length) out.push(`Further out: ${later.length} (look horizon with from and to).`);
  const due = (days: number) => hoursOf(items.filter((i) => i.date <= addDays(today, days - 1)));
  out.push(`Work due (late included): ${hoursText(due(7))} in the next 7 days, ${hoursText(due(14))} in the next 14.`);
  return out.join('\n');
}

/* ------------------------------ the screen ------------------------------ */

export interface ListSection {
  id: string;
  title: string;
  items: DatedItem[];
  hours: number;
}

/** Late, Today, This week, Next week, then Later by month. Open items only, in date order. */
export function sectionsOf(open: readonly DatedItem[], today: string): ListSection[] {
  const sunday = addDays(weekStart(today), 6);
  const nextSunday = addDays(sunday, 7);
  const groups = new Map<string, { title: string; items: DatedItem[] }>();
  const put = (id: string, title: string, i: DatedItem) => {
    const g = groups.get(id) ?? { title, items: [] };
    g.items.push(i);
    groups.set(id, g);
  };
  for (const i of open) {
    if (!isOpen(i)) continue;
    if (i.date < today) put('late', 'Late', i);
    else if (i.date === today) put('today', 'Today', i);
    else if (i.date <= sunday) put('week', 'This week', i);
    else if (i.date <= nextSunday) put('next', 'Next week', i);
    else put(`m-${i.date.slice(0, 7)}`, monthLabel(i.date, today), i);
  }
  const order = (id: string) => ({ late: '0', today: '1', week: '2', next: '3' })[id] ?? `4${id}`;
  return [...groups]
    .sort((a, b) => order(a[0]).localeCompare(order(b[0])))
    .map(([id, g]) => ({ id, title: g.title, items: g.items, hours: hoursOf(g.items) }));
}

/* ------------------------------ the home tile ------------------------------ */

export const TILE_NEXT = 5;

export interface TileRow {
  key: string;
  text: string;
  /** Right side: "2 days late", "Today 10:00", "Fri", "in 12 days"; for a quest, its label. */
  when: string;
  hours?: string;
  late: boolean;
  done: boolean;
  /** A dated item, or a quest on a day log. */
  ref: { kind: 'dated'; id: string } | { kind: 'quest'; date: string; id: string; label: 'promised' | 'quest' };
}

/**
 * Most urgent first: late items, today's items and today's promises and quests, then up to five of
 * the next ones. `items` are open items plus any ticked today (shown done, so a tick can be undone).
 */
export function tileRows(items: readonly DatedItem[], quests: readonly { date: string; id: string; text: string; done: boolean; label: 'promised' | 'quest'; late?: boolean }[], today: string): TileRow[] {
  const row = (i: DatedItem): TileRow => ({
    key: i.id,
    text: i.text,
    when: whenWords(i.date, today, i.time),
    hours: i.hoursLeft ? hoursText(i.hoursLeft) : undefined,
    late: isOpen(i) && i.date < today,
    done: !!i.doneAt,
    ref: { kind: 'dated', id: i.id },
  });
  const late = items.filter((i) => i.date < today);
  const now = items.filter((i) => i.date === today);
  const next = items.filter((i) => i.date > today).slice(0, TILE_NEXT);
  const questRow = (q: (typeof quests)[number]): TileRow => ({
    key: `${q.date}-${q.id}`,
    text: q.text,
    // A promise from an earlier day says how late it is; today's say what they are.
    when: q.late ? `promised, ${whenWords(q.date, today)}` : q.label,
    late: !!q.late && !q.done,
    done: q.done,
    ref: { kind: 'quest', date: q.date, id: q.id, label: q.label },
  });
  return [
    ...late.map(row),
    ...quests.filter((q) => q.late).map(questRow),
    ...now.map(row),
    ...quests.filter((q) => !q.late).map(questRow),
    ...next.map(row),
  ];
}

/** The quiet count on the tile: open items due by Sunday, late ones included ("3 this week"). */
export function weekCount(items: readonly DatedItem[], today: string): number {
  const sunday = addDays(weekStart(today), 6);
  return items.filter((i) => isOpen(i) && i.date <= sunday).length;
}
