/**
 * How he is, as Claude sees it: a check-in kept from what he says, his check-ins to look at, how he
 * has been in every prompt, and how to talk when he opens up (anywhere, and more so on the Feelings
 * screen). Nothing here scores him: a check-in changes no points, streak, quest or stat.
 */
import { CHECKIN_FEELINGS_MAX, CHECKIN_FEELING_CHARS, CHECKIN_NOTE_CHARS, checkinRepo, cleanFeelings } from '@/data/checkinRepo';
import { profileRepo } from '@/data/repo';
import type { Checkin } from '@/data/types';
import type { AssistantPart, PartRun } from '@/features/console/partTypes';
import { dayKeyOf, given, obj, str, strings, type Raw } from '@/features/console/raw';
import { addDays, daysBetween } from '@/lib/dates';
import { stripMoney } from '@/lib/prompt/shared';
import { dayAverages, dayName, fewWords, moodOf, moodWord, one, timeOf, weekCompare, whenOf } from './lib';

/** Days a look reads when no range is given. */
export const LOOK_DAYS = 14;
/** The longest range one look reads. */
export const LOOK_MAX_DAYS = 92;
/** Lines one look lists, the latest kept. */
export const LOOK_MAX_LINES = 60;
/** Characters of the context block, at most. */
export const CONTEXT_MAX = 700;
/** A check-in Claude sends again within this many minutes, the same in every word, is the same one. */
const SAME_MINUTES = 15;

export const FEELINGS_RULES =
  'When he says how he feels, anywhere: answer the feeling first, in one sentence, in his words. Keep a check-in with checkin when he gives a number or clearly places himself; never guess one. Do not turn a feeling into a task or a plan unless he asks. No diagnosis and no labels for him, and never remember one he did not use. If he ever speaks of wanting to die, of hurting himself or of being in danger: say plainly that you are concerned, ask whether he is safe right now, stay in the conversation, and point him to a person he trusts today and to Tele-MANAS on 14416 (free, 24 hours) or 112. Never describe ways to hurt himself, and never agree that things are hopeless.';

export const FEELINGS_SPACE_RULES =
  "He came here to talk about how he is. Listen first: say back what you heard in his words and ask one open question. No advice, no plans, no quests and no talk of points unless he asks for them. Longer and slower answers are fine here. You are not a therapist and do not act as one: no diagnosis, no clinical words for him. Do not agree with all-or-nothing conclusions; stay with what is true. You are one support among others: ask who is around him and point toward them, never away. What helps him, in his words, goes on the notebook page 'What helps'.";

async function noMoney(): Promise<boolean> {
  return (await profileRepo.get())?.settings.excludeMoney === true;
}

/** His line as it may go into a prompt: money taken out when he asked for that. */
function noteFor(note: string | undefined, hideMoney: boolean): string | undefined {
  if (!note) return undefined;
  const s = hideMoney ? stripMoney(note).trim() : note;
  return s || undefined;
}

function feelingsOf(v: unknown): string[] {
  if (typeof v === 'string') return v.split(/[,;]| and /).map((w) => w.trim()).filter(Boolean);
  return strings(v, 60);
}

function sameAs(c: Checkin, mood: number, feelings: string[], note: string | undefined, now: Date): boolean {
  const mins = (now.getTime() - new Date(c.at).getTime()) / 60_000;
  return mins >= 0 && mins <= SAME_MINUTES && c.mood === mood && (c.note ?? '') === (note ?? '') && (c.feelings ?? []).join(',') === feelings.join(',');
}

async function runCheckin(input: Raw, run: PartRun): Promise<void> {
  if (!given(input.checkin)) return;
  const c = obj(input.checkin);
  if (!c) {
    run.problem('checkin is one object with mood, and optionally energy, feelings and note; nothing was kept.');
    return;
  }
  if (!given(c.mood)) {
    run.problem('A check-in needs his mood from 1 (very low) to 5 (very good). Ask him, or leave it out; nothing was kept.');
    return;
  }
  const mood = moodOf(c.mood);
  if (mood === undefined) {
    run.problem(`The mood ${String(c.mood).slice(0, 20)} is not a step from 1 (very low) to 5 (very good); nothing was kept. Ask him where he is.`);
    return;
  }
  let energy: number | undefined;
  if (given(c.energy)) {
    energy = moodOf(c.energy);
    if (energy === undefined) run.problem(`Energy is 1 to 5; ${String(c.energy).slice(0, 20)} was left out of the check-in.`);
  }
  const words = feelingsOf(c.feelings);
  const feelings = cleanFeelings(words.map((w) => w.slice(0, CHECKIN_FEELING_CHARS)));
  if (new Set(words.map((w) => w.toLowerCase().replace(/\s+/g, ' '))).size > CHECKIN_FEELINGS_MAX) {
    run.problem(`A check-in keeps at most ${CHECKIN_FEELINGS_MAX} feelings; the first ${CHECKIN_FEELINGS_MAX} were kept.`);
  }
  const note = str(c.note, CHECKIN_NOTE_CHARS);

  const today = await checkinRepo.forDay(run.date);
  const last = today[today.length - 1];
  if (last && sameAs(last, mood, feelings, note, run.now)) {
    run.keep(`Already kept: ${moodWord(mood)}${feelings.length ? `, ${feelings.join(', ')}` : ''}`);
    return;
  }
  await checkinRepo.add({ date: run.date, mood, energy, feelings, note, by: 'claude', at: run.now.toISOString() });
  run.keep(`${moodWord(mood)}${feelings.length ? `, ${feelings.join(', ')}` : ''}`);
}

/** A range from look's from and to: the last 14 days when neither is given. */
function rangeOf(input: Raw, today: string): { from: string; to: string } {
  const to = given(input.to) ? dayKeyOf(input.to, today) : today;
  if (!to) throw new Error(`to is 'today', 'yesterday' or YYYY-MM-DD; ${String(input.to)} is not a day.`);
  const from = given(input.from) ? dayKeyOf(input.from, today) : addDays(to, -(LOOK_DAYS - 1));
  if (!from) throw new Error(`from is 'today', 'yesterday' or YYYY-MM-DD; ${String(input.from)} is not a day.`);
  if (from > to) throw new Error(`from (${from}) is after to (${to}); swap them.`);
  if (daysBetween(from, to) >= LOOK_MAX_DAYS) return { from: addDays(to, -(LOOK_MAX_DAYS - 1)), to };
  return { from, to };
}

function lineOf(c: Checkin, hideMoney: boolean): string {
  const feelings = c.feelings?.length ? `; ${c.feelings.join(', ')}` : '';
  const energy = c.energy ? `; energy ${c.energy}` : '';
  const note = noteFor(c.note, hideMoney);
  return `- ${dayName(c.date)} ${timeOf(c.at)}: ${c.mood} ${moodWord(c.mood)}${energy}${feelings}${note ? `; "${note}"` : ''}${c.by ? ` (${c.by === 'you' ? 'tapped by him' : 'kept by you'})` : ''}`;
}

async function lookFeelings(input: Raw, at: { date: string }): Promise<string> {
  const { from, to } = rangeOf(input, at.date);
  const rows = await checkinRepo.between(from, to);
  const head = `Check-ins ${dayName(from)} to ${dayName(to)}`;
  if (!rows.length) return `${head}: none.`;
  const hideMoney = await noMoney();
  const days = dayAverages(rows);
  const avg = [...days.values()].reduce((a, b) => a + b, 0) / days.size;
  const energies = rows.map((r) => r.energy).filter((e): e is number => typeof e === 'number');
  const shown = rows.slice(-LOOK_MAX_LINES);
  const lines = [
    `${head}: ${rows.length} on ${days.size} ${days.size === 1 ? 'day' : 'days'}${shown.length < rows.length ? ` (the latest ${shown.length} listed)` : ''}.`,
    ...shown.map((c) => lineOf(c, hideMoney)),
    `Mood averaged ${one(avg)} over those days${energies.length ? `; energy ${one(energies.reduce((a, b) => a + b, 0) / energies.length)}` : ''}.`,
  ];
  if (to === at.date) {
    const w = weekCompare(await checkinRepo.between(addDays(at.date, -13), at.date), at.date);
    if (w.last !== undefined && w.before !== undefined) lines.push(`Last 7 days ${one(w.last)} (${w.lastDays} days), the 7 before ${one(w.before)} (${w.beforeDays} days).`);
  }
  return lines.join('\n');
}

/** The block for the prompt: the last check-in, the week against the one before, a long quiet. */
export async function feelingsContext(at: { date: string; now: Date }): Promise<string | undefined> {
  const last = await checkinRepo.latest();
  if (!last) return undefined;
  const hideMoney = await noMoney();
  const note = noteFor(last.note, hideMoney);
  const lines = ['## How he has been'];
  const feelings = last.feelings?.length ? `, ${last.feelings.join(', ')}` : '';
  lines.push(`Last check-in ${whenOf(last.date, at.date)} ${timeOf(last.at)}: ${moodWord(last.mood)} (${last.mood} of 5)${feelings}${note ? `. "${fewWords(note, 90)}"` : ''}.`);
  const w = weekCompare(await checkinRepo.between(addDays(at.date, -13), at.date), at.date);
  if (w.last !== undefined) {
    lines.push(`Last 7 days averaged ${one(w.last)} (${w.lastDays} ${w.lastDays === 1 ? 'day' : 'days'})${w.before !== undefined ? `, the 7 before ${one(w.before)} (${w.beforeDays} ${w.beforeDays === 1 ? 'day' : 'days'})` : ''}.`);
  }
  const quiet = daysBetween(last.date, at.date);
  if (quiet > 3) lines.push(`No check-in for ${quiet} days. Ask how he is only if it fits; do not press.`);
  return lines.join('\n').slice(0, CONTEXT_MAX);
}

/** What is open on the Feelings screen: today's check-ins in a line. */
export async function feelingsNote(_pathname: string, at: { date: string }): Promise<string | undefined> {
  const today = await checkinRepo.forDay(at.date);
  const last = today[today.length - 1];
  if (!last) return 'He has not checked in today.';
  const feelings = last.feelings?.length ? `, ${last.feelings.join(', ')}` : '';
  return `Today he has checked in ${today.length === 1 ? 'once' : `${today.length} times`}; the last at ${timeOf(last.at)}: ${moodWord(last.mood)}${feelings}.`;
}

export const feelingsPart: AssistantPart = {
  id: 'feelings',
  shelf: { label: 'Feelings', path: '/feelings' },
  fields: {
    log: {
      checkin: {
        type: 'object',
        description: 'One check-in on how he is.',
        properties: {
          mood: { type: 'integer', description: '1 very low to 5 very good' },
          energy: { type: 'integer' },
          feelings: { type: 'array', items: { type: 'string' } },
          note: { type: 'string' },
        },
        required: ['mood'],
      },
    },
  },
  run: { log: runCheckin },
  looks: { feelings: lookFeelings },
  screens: { feelings: { path: '/feelings', label: 'Feelings' } },
  describe: {
    log: 'checkin: one check-in on how he is (mood 1 to 5, his feelings, his line). Nothing is scored.',
    look: 'feelings: his check-ins and averages, from and to.',
  },
  toolNotes:
    'log: checkin keeps one check-in on how he is: mood 1 (very low) to 5 (very good), energy 1 to 5, feelings (his words, at most six) and note (what is behind it, in his words). Give mood only when he said a number or his words place him without doubt; otherwise leave checkin out. It changes no points. look with what feelings reads his check-ins from and to (default the last 14 days) with the averages.',
  rules: { title: 'How he is', body: FEELINGS_RULES },
  context: feelingsContext,
  space: { path: '/feelings', label: 'the Feelings screen', pace: 'steady', rules: FEELINGS_SPACE_RULES, note: feelingsNote },
  examples: {
    log: { checkin: { mood: 2, energy: 2, feelings: ['Tired', 'anxious'], note: 'Client went quiet.' } },
    looks: [{ what: 'feelings' }, { what: 'feelings', from: 'yesterday', to: 'today' }],
  },
};
