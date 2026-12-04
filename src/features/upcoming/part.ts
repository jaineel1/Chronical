/** What Claude can do with coming up: fields on the tools, look kinds, context and rules. See console/partTypes.ts. */
import { DATED_PERSON_CHARS, DATED_TEXT_CHARS, datedRepo, isOpen, type DatedDraft } from '@/data/datedRepo';
import { AREA_IDS, DATED_KINDS, type AreaId, type DatedItem } from '@/data/types';
import type { AssistantPart, PartRun } from '@/features/console/partTypes';
import { matchName, plainName } from '@/features/console/match';
import { dayKeyOf, given, list, ranged, str, strings, type Raw } from '@/features/console/raw';
import { addDays, daysBetween } from '@/lib/dates';
import { HORIZON_DAYS, RANGE_CAP_DAYS, contextText, horizonText } from './horizon';
import { PROMISE_LATE_DAYS, moneyAllowed, readPromises } from './queries';
import { dayShort, kindOf, timeOf } from './when';

/** Entries one call may carry, across the three fields. */
export const MAX_ENTRIES = 20;
export const MAX_HOURS = 500;

const s = { type: 'string' };

const FIELDS = {
  dates: {
    type: 'array',
    items: {
      type: 'object',
      properties: { text: s, date: s, time: s, kind: { type: 'string', enum: [...DATED_KINDS] }, hours: { type: 'number' }, person: s, area: s },
      required: ['text'],
    },
  },
  datesDone: { type: 'array', items: s },
  datesDropped: { type: 'array', items: s },
};

function areaOf(v: unknown): AreaId | undefined {
  const a = typeof v === 'string' ? v.trim().toLowerCase() : '';
  return (AREA_IDS as readonly string[]).includes(a) ? (a as AreaId) : undefined;
}

function when(date: string, time?: string): string {
  return `${dayShort(date)}${time ? ` ${time}` : ''}`;
}

/**
 * The open item a filed text names, strictly: only names whose words hold all of the other's words
 * (or the same name) count, so "Phone call with Rajan" never changes "Phone bill".
 */
function sameThing(open: readonly DatedItem[], text: string) {
  const w = new Set(plainName(text).split(' ').filter(Boolean));
  const near = open.filter((i) => {
    const own = plainName(i.text).split(' ').filter(Boolean);
    const ownSet = new Set(own);
    return (own.length > 0 && own.every((t) => w.has(t))) || (w.size > 0 && [...w].every((t) => ownSet.has(t)));
  });
  return matchName(near, (i) => i.text, text);
}

async function fileDates(entries: Raw[], run: PartRun): Promise<void> {
  for (const e of entries) {
    const text = str(e.text, DATED_TEXT_CHARS);
    if (!text) {
      run.problem('A dated entry came without its text; say what it is.');
      continue;
    }
    let date: string | undefined;
    if (given(e.date)) {
      date = dayKeyOf(e.date, run.date);
      if (!date) {
        run.problem(`"${text}" was not filed: "${String(e.date)}" is not a day. Use today, tomorrow or YYYY-MM-DD.`);
        continue;
      }
    }
    let time: string | null | undefined;
    if (given(e.time)) {
      time = String(e.time).trim().toLowerCase() === 'none' ? null : timeOf(e.time);
      if (time === undefined) {
        run.problem(`"${text}" was not filed: the time "${String(e.time)}" is not HH:MM on a 24-hour clock.`);
        continue;
      }
    }
    let hours: number | undefined;
    if (given(e.hours)) {
      hours = ranged(e.hours, 0, MAX_HOURS);
      if (hours === undefined) {
        run.problem(`"${text}" was not filed: hours must be a number from 0 to ${MAX_HOURS}.`);
        continue;
      }
    }
    const kind = kindOf(e.kind);
    const person = str(e.person, DATED_PERSON_CHARS);
    const area = areaOf(e.area);

    const match = sameThing(await datedRepo.list({ open: true }), text);
    if (match.kind === 'many') {
      run.problem(`"${text}" could be ${match.names.map((n) => `"${n}"`).join(' or ')}; ask which, then send its full name.`);
      continue;
    }
    if (match.kind === 'one') {
      const item = match.item;
      const changes: Parameters<typeof datedRepo.update>[1] = {};
      if (date && date !== item.date) changes.date = date;
      if (time !== undefined && (time ?? undefined) !== item.time) changes.time = time ?? undefined;
      if (hours !== undefined && hours !== item.hoursLeft) changes.hoursLeft = hours;
      if (kind && kind !== item.kind) changes.kind = kind;
      if (person && person !== item.person) changes.person = person;
      if (area && area !== item.area) changes.area = area;
      if (!Object.keys(changes).length) {
        run.problem(`"${item.text}" is already filed for ${when(item.date, item.time)}; nothing in this entry changes it.`);
        continue;
      }
      const next = await datedRepo.update(item.id, changes);
      if (!next) continue;
      const moved = changes.date || 'time' in changes ? `moved to ${when(next.date, next.time)}` : 'changed';
      const size = changes.hoursLeft !== undefined ? `, ${next.hoursLeft} h left` : '';
      run.keep(`${next.text}, ${moved}${size}`);
      continue;
    }
    if (!date) {
      run.problem(`"${text}" was not filed: it needs a date (today, tomorrow or YYYY-MM-DD).`);
      continue;
    }
    const draft: DatedDraft = { text, date, kind: kind ?? 'other', time: time ?? undefined, hoursLeft: hours, person, area };
    const added = await datedRepo.add(draft);
    run.keep(`${added.text}, ${when(added.date, added.time)}`);
  }
}

async function closeDates(names: string[], done: boolean, run: PartRun): Promise<void> {
  for (const name of names) {
    const open = await datedRepo.list({ open: true });
    const m = matchName(open, (i) => i.text, name);
    if (m.kind === 'many') {
      run.problem(`"${name}" could be ${m.names.map((n) => `"${n}"`).join(' or ')}; ask which.`);
      continue;
    }
    if (m.kind === 'none') {
      const closed = (await datedRepo.list()).filter((i) => !isOpen(i));
      const c = matchName(closed, (i) => i.text, name);
      run.problem(c.kind === 'one' ? `"${c.item.text}" is already ${c.item.doneAt ? 'done' : 'dropped'}.` : `Nothing open is called "${name}".`);
      continue;
    }
    if (done) await datedRepo.setDone(m.item.id, true);
    else await datedRepo.drop(m.item.id);
    run.keep(`${m.item.text}, ${done ? 'done' : 'dropped'}`);
  }
}

async function runPlan(input: Raw, run: PartRun): Promise<void> {
  const raw = { dates: list(input.dates), done: strings(input.datesDone, DATED_TEXT_CHARS), dropped: strings(input.datesDropped, DATED_TEXT_CHARS) };
  if (!raw.dates.length && !raw.done.length && !raw.dropped.length) {
    if (given(input.dates) || given(input.datesDone) || given(input.datesDropped)) run.problem('dates, datesDone and datesDropped are lists; nothing in them could be read.');
    return;
  }
  let room = MAX_ENTRIES;
  const take = <T,>(xs: T[]): T[] => {
    const kept = xs.slice(0, Math.max(0, room));
    room -= kept.length;
    return kept;
  };
  const total = raw.dates.length + raw.done.length + raw.dropped.length;
  const dates = take(raw.dates);
  const done = take(raw.done);
  const dropped = take(raw.dropped);
  await fileDates(dates, run);
  await closeDates(done, true, run);
  await closeDates(dropped, false, run);
  if (total > MAX_ENTRIES) run.problem(`Only the first ${MAX_ENTRIES} dated entries were read; send the other ${total - MAX_ENTRIES} in another call.`);
}

async function lookHorizon(input: Raw, at: { date: string }): Promise<string> {
  const today = at.date;
  const day = (v: unknown, name: string) => {
    if (!given(v)) return undefined;
    const k = dayKeyOf(v, today);
    if (!k) throw new Error(`${name} "${String(v)}" is not a day. Use today, tomorrow or YYYY-MM-DD.`);
    return k;
  };
  let from = day(input.from, 'from');
  let to = day(input.to, 'to');
  if (to && !from) from = today < to ? today : addDays(to, -HORIZON_DAYS);
  if (from && !to) to = addDays(from, HORIZON_DAYS);
  let note = '';
  if (from && to) {
    if (to < from) throw new Error('to is before from.');
    if (daysBetween(from, to) > RANGE_CAP_DAYS) {
      to = addDays(from, RANGE_CAP_DAYS);
      note = `\n(Cut at ${RANGE_CAP_DAYS} days, to ${dayShort(to)}; ask for the rest with a later from.)`;
    }
  }
  const all = str(input.query)?.toLowerCase() === 'all';
  const end = to ?? addDays(today, HORIZON_DAYS);
  const items = await datedRepo.list(from ? { from, to: end } : { to: end });
  const promises = await readPromises(from ?? addDays(today, -PROMISE_LATE_DAYS), end);
  return horizonText({ items, promises, today, from, to, all, money: await moneyAllowed() }) + note;
}

const RULES = `Coming up is the one list of what the world expects of them on a date: exams, deliverables, bills, meetings, follow-ups. It holds any distance ahead, and nothing leaves it until it is done or dropped.
- File any date they mention, or that shows in a photo they send (an exam schedule, a bill, an invite), at once with plan's dates; no yes is needed. Say it in a few words ("Filed: OS mid-sem, Mon 7 Dec 9:30").
- A deliverable or an exam gets a size. If they did not say, ask "how many hours is that?" once; if they do not know, move on.
- What goes where: a promise is something they said they will do on a day (plan's promises); a dated item is something the world expects on a date; a step of a goal is a milestone (propose). Never file one thing twice.
- When you plan a day or a week, read what is coming first (the block below; look horizon for more). Timed items do not move: never put a block on top of one. If the hours due this week do not fit the hours they really have, say so in hours ("24 h due, about 15 free") and offer what to move, drop or shrink. Do not pretend it fits.
- Raise a late item once, plainly: done, moved or dropped? Then file the answer.
- When you recommend they try something for a while (a supplement, a routine, a study method), file a check date ("Check: creatine, keep or stop?") so the verdict actually happens.
- A reminder: when they ask to be reminded of something at a time, or want their assistant outside Chronicle (Claude Duet) to do or check something then, file it as a dated item with its date and time and begin the text with "Remind: ". Chronicle cannot notify by itself; that assistant reads these and does the reminding. Say so in a few words.
- Money: with nothing else said, a bill is a date and a name, not an amount.`;

const NOTES = `plan also files what is coming up, at once, with no yes needed. dates [{text, date, time, kind, hours, person, area}]: text in their words; date 'today', 'tomorrow' or YYYY-MM-DD, any distance ahead, or past for something already late; time 'HH:MM' 24-hour ('none' clears it); kind one of ${DATED_KINDS.join(', ')}; hours of work still needed, 0 to ${MAX_HOURS}; person by name; area a life area id. An entry whose text names an open item changes that item (new date, time, hours, kind) instead of adding a twin, so send the item's name to move it; for a new one with the same name (next month's bill), give it its own words. datesDone ['name']: tick the open items named. datesDropped ['name']: drop them. At most ${MAX_ENTRIES} entries a call; plan's date is still required, and with only these fields no day plan is written.
look horizon: what is late and the next ${HORIZON_DAYS} days by week, with the hours of work each week holds and the promises in that range; with from and to, that range (at most ${RANGE_CAP_DAYS} days); query 'all' adds what is done and dropped.`;

export const upcomingPart: AssistantPart = {
  id: 'upcoming',
  shelf: { label: 'Coming up', path: '/upcoming' },
  fields: { plan: FIELDS },
  run: { plan: runPlan },
  looks: { horizon: lookHorizon },
  screens: { upcoming: { path: '/upcoming', label: 'what is coming up' } },
  describe: { plan: 'Also files, moves, ticks and drops anything with a date (exams, deadlines, bills, events, follow-ups), any distance ahead.' },
  toolNotes: NOTES,
  rules: { title: 'Coming up', body: RULES },
  async context(at) {
    const open = await datedRepo.list({ open: true });
    return contextText(open, at.date, await moneyAllowed());
  },
  examples: {
    async setup() {
      await datedRepo.add({ text: 'Phone bill', date: '2026-11-28', kind: 'bill' });
      await datedRepo.add({ text: 'Design meetup', date: '2026-11-30', kind: 'event' });
    },
    plan: {
      dates: [{ text: 'OS mid-sem', date: '2026-12-07', time: '09:30', kind: 'exam', hours: 18, person: 'Prof Rao', area: 'learning' }],
      datesDone: ['Phone bill'],
      datesDropped: ['meetup'],
    },
    looks: [{ what: 'horizon' }, { what: 'horizon', from: '2026-12-01', to: '2026-12-31', query: 'all' }],
  },
};
