/**
 * Money, as Claude sees it: a line kept for each amount he says he spent or got (`log.spends`), his
 * lines and totals to look at, this month in one line of the prompt, and how to talk on the Money
 * screen. Private by choice: with `settings.excludeMoney` the context and the space note say nothing
 * and the look answers only that money is kept out.
 */
import { profileRepo } from '@/data/repo';
import { SPEND_CATEGORY_CHARS, SPEND_MAX, SPEND_TEXT_CHARS, cleanAmount, monthRange, shiftMonth, spendRepo, totalsOf } from '@/data/spendRepo';
import type { Spend } from '@/data/types';
import type { AssistantPart, PartRun } from '@/features/console/partTypes';
import { dayKeyOf, given, list, str, type Raw } from '@/features/console/raw';
import { daysBetween, monthKey } from '@/lib/dates';
import { dayLabel, monthFromPath, monthLabel, rupees } from './lib';

/** Lines one log call keeps, at most. */
export const SPENDS_MAX = 20;
/** Lines one look lists, the latest kept. */
export const LOOK_MAX_LINES = 80;
/** The longest range one look reads, in days. */
export const LOOK_MAX_DAYS = 370;
/** A line Claude sends again within this many minutes, the same in every word, is the same one. */
const SAME_MINUTES = 15;
export const KEPT_OUT = 'Money is kept out of prompts.';

export const MONEY_RULES =
  'Keep money with spends only when he says a number; never estimate, round or guess one, and ask when he gives none. One line per amount. Category is his word, lower case (food, fuel, rent); kind in for money that came in. You may give totals, where it went and what is left of his budget. No advice on investments, trading, stocks or loans.';

export const MONEY_SPACE_RULES =
  'He has his money open. Numbers first, short answers. Log what he says he spent with spends, one line per amount, in his category words; read before you answer about totals (look money). When he asks where it went, give the top categories and compare with last month. Never guess an amount. His budget is set on this screen, not by you. No advice on investments, trading, stocks or loans: say that is outside what you do here.';

async function hidden(): Promise<boolean> {
  return (await profileRepo.get())?.settings.excludeMoney === true;
}

function lineOf(s: Spend): string {
  const what = [s.category, s.text].filter(Boolean).join(', ');
  return `${s.kind === 'in' ? 'in' : 'out'} ${rupees(s.amount)}${what ? ` ${what}` : ''}`;
}

function sameAs(s: Spend, d: { date: string; amount: number; kind: Spend['kind']; category?: string; text?: string }): boolean {
  const mins = (Date.now() - new Date(s.createdAt).getTime()) / 60_000;
  return mins >= 0 && mins <= SAME_MINUTES && s.date === d.date && s.amount === d.amount && s.kind === d.kind && (s.category ?? '') === (d.category ?? '') && (s.text ?? '') === (d.text ?? '');
}

async function runSpends(input: Raw, run: PartRun): Promise<void> {
  if (!given(input.spends)) return;
  const raw = Array.isArray(input.spends) ? input.spends : [input.spends];
  const items = list(raw);
  if (!items.length) {
    run.problem('spends is a list of objects with amount, and optionally text, category, kind and date; nothing was kept.');
    return;
  }
  if (items.length > SPENDS_MAX) run.problem(`One call keeps at most ${SPENDS_MAX} money lines; the first ${SPENDS_MAX} were kept.`);
  for (const item of items.slice(0, SPENDS_MAX)) {
    const amount = cleanAmount(item.amount);
    const said = str(item.amount, 30) ?? 'nothing';
    if (amount === undefined) {
      run.problem(`The amount ${said} is not a number of rupees above 0 and at most ${SPEND_MAX}; that line was not kept. Ask him for the number.`);
      continue;
    }
    const date = given(item.date) ? dayKeyOf(item.date, run.date) : run.date;
    if (!date) {
      run.problem(`The date ${String(item.date).slice(0, 20)} is not 'today', 'yesterday' or YYYY-MM-DD; ${rupees(amount)} was not kept.`);
      continue;
    }
    if (date > run.date) {
      run.problem(`${date} has not happened yet; ${rupees(amount)} was not kept. Money is logged on the day it went.`);
      continue;
    }
    const kindRaw = str(item.kind, 10)?.toLowerCase();
    if (kindRaw && kindRaw !== 'in' && kindRaw !== 'out') run.problem(`kind is out or in; ${kindRaw} was read as out.`);
    const kind: Spend['kind'] = kindRaw === 'in' ? 'in' : 'out';
    const category = str(item.category, SPEND_CATEGORY_CHARS)?.toLowerCase();
    const text = str(item.text, SPEND_TEXT_CHARS);
    const draft = { date, amount, kind, category, text };
    const that = await spendRepo.forDay(date);
    const same = that.find((s) => s.by === 'claude' && sameAs(s, draft));
    if (same) {
      run.keep(`Already kept: ${lineOf(same)}`);
      continue;
    }
    const row = await spendRepo.add({ ...draft, by: 'claude' });
    run.keep(`${lineOf(row)}${date !== run.date ? ` (${dayLabel(date)})` : ''}`);
  }
}

function rangeOf(input: Raw, today: string): { from: string; to: string } {
  const month = monthRange(monthKey(today));
  const to = given(input.to) ? dayKeyOf(input.to, today) : today;
  if (!to) throw new Error(`to is 'today', 'yesterday' or YYYY-MM-DD; ${String(input.to)} is not a day.`);
  const from = given(input.from) ? dayKeyOf(input.from, today) : given(input.to) ? monthRange(monthKey(to)).from : month.from;
  if (!from) throw new Error(`from is 'today', 'yesterday' or YYYY-MM-DD; ${String(input.from)} is not a day.`);
  if (from > to) throw new Error(`from (${from}) is after to (${to}); swap them.`);
  if (daysBetween(from, to) >= LOOK_MAX_DAYS) throw new Error(`A look reads at most ${LOOK_MAX_DAYS} days; ask for a shorter range.`);
  return { from, to };
}

async function lookMoney(input: Raw, at: { date: string }): Promise<string> {
  if (await hidden()) return KEPT_OUT;
  const { from, to } = rangeOf(input, at.date);
  const rows = await spendRepo.between(from, to);
  const head = `Money ${dayLabel(from)} to ${dayLabel(to)}`;
  if (!rows.length) return `${head}: no lines.`;
  const t = totalsOf(monthKey(from), rows);
  const shown = rows.slice(-LOOK_MAX_LINES);
  const lines = [
    `${head}: out ${rupees(t.out)}, in ${rupees(t.in)}, ${rows.length} lines${shown.length < rows.length ? ` (the latest ${shown.length} listed)` : ''}.`,
    ...(t.categories.length ? [`By category: ${t.categories.slice(0, 8).map((c) => `${c.category} ${rupees(c.amount)}`).join(', ')}.`] : []),
    ...shown.map((s) => `- ${dayLabel(s.date)}: ${lineOf(s)}`),
  ];
  const budget = (await profileRepo.get())?.settings.monthBudget;
  if (budget && from === monthRange(monthKey(from)).from && monthKey(from) === monthKey(to)) lines.push(`Budget ${rupees(budget)}; ${t.out <= budget ? `${rupees(budget - t.out)} left` : `${rupees(t.out - budget)} over`}.`);
  return lines.join('\n');
}

/** This month in one line: out, in, the top three categories, and the budget when one is set. */
export async function moneyContext(at: { date: string; now: Date }): Promise<string | undefined> {
  const profile = await profileRepo.get();
  if (profile?.settings.excludeMoney === true) return undefined;
  const month = monthKey(at.date);
  const t = await spendRepo.monthTotals(month);
  if (!t.lines) return undefined;
  const top = t.categories.slice(0, 3).map((c) => `${c.category} ${rupees(c.amount)}`).join(', ');
  const budget = profile?.settings.monthBudget;
  const left = budget ? `; budget ${rupees(budget)}, ${t.out <= budget ? `${rupees(budget - t.out)} left` : `${rupees(t.out - budget)} over`}` : '';
  return `## Money\n${monthLabel(month)} so far: out ${rupees(t.out)}, in ${rupees(t.in)}${top ? `; most on ${top}` : ''}${left}.`.slice(0, 600);
}

/** What the Money screen shows: the month open and its two totals. */
export async function moneyNote(pathname: string, at: { date: string }): Promise<string | undefined> {
  if (await hidden()) return `He has the Money screen open. ${KEPT_OUT}`;
  const month = monthFromPath(pathname.replace(/^\/money/, '')) ?? monthKey(at.date);
  const t = await spendRepo.monthTotals(month);
  const which = month === monthKey(at.date) ? 'this month' : month === shiftMonth(monthKey(at.date), -1) ? 'last month' : monthLabel(month);
  return `He is looking at ${which} (${monthLabel(month)}): out ${rupees(t.out)}, in ${rupees(t.in)}, ${t.lines} lines.`;
}

export const moneyPart: AssistantPart = {
  id: 'money',
  shelf: { label: 'Money', path: '/money' },
  fields: {
    log: {
      spends: {
        type: 'array',
        description: 'Money he said went out or came in, rupees.',
        items: {
          type: 'object',
          properties: { amount: { type: 'number' }, text: { type: 'string' }, category: { type: 'string' }, kind: { enum: ['out', 'in'] }, date: { type: 'string' } },
          required: ['amount'],
        },
      },
    },
  },
  run: { log: runSpends },
  looks: { money: lookMoney },
  screens: { money: { path: '/money', label: 'Money' } },
  describe: {
    log: 'spends: money he said went out or came in, in rupees, one line per amount.',
    look: 'money: his money lines and totals, from and to (default this month).',
  },
  toolNotes:
    'log: spends keeps money lines, each with amount (rupees, above 0, at most 10000000), text (what it was), category (his word, lower case), kind out or in (out when left out) and date (today when left out). look with what money reads his lines and totals from and to (default this month).',
  rules: { title: 'Money', body: MONEY_RULES },
  context: moneyContext,
  space: { path: '/money', label: 'the Money screen', rules: MONEY_SPACE_RULES, note: moneyNote },
  examples: {
    log: { spends: [{ amount: 450, text: 'Lunch at the canteen', category: 'Food' }, { amount: 25000, category: 'client', kind: 'in', date: 'yesterday' }] },
    looks: [{ what: 'money' }, { what: 'money', from: 'yesterday', to: 'today' }],
  },
};
