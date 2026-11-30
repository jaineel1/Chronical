/** What Claude can do with the notebook: fields on the tools, look kinds, context and rules. See console/partTypes.ts. */
import { PAGE_BODY_CHARS, PAGE_SUMMARY_CHARS, PAGE_TITLE_CHARS, pageRepo, writtenAtOf, byWritten } from '@/data/pageRepo';
import { profileRepo } from '@/data/repo';
import type { Page } from '@/data/types';
import { matchName, plainName, type Match } from '@/features/console/match';
import type { AssistantPart, PartRun } from '@/features/console/partTypes';
import { boolOf, given, list, longStr, obj, str, strings, type Raw } from '@/features/console/raw';
import { areaOfName } from '@/lib/game/areas';
import { agoLabel } from './format';

/** Pages one call may write. */
export const PAGES_MAX = 4;
/** Titles one call may put away. */
export const DROP_MAX = 8;
/** Characters of all pinned bodies together in the prompt. */
export const PINNED_BUDGET = 1800;
/** One-line pages in the prompt after the pinned ones. */
export const CONTEXT_LINES = 20;
export const CUT_NOTE = '(cut: read it with look)';

/** Words that say "a page" without saying which: "the training page" is "training". */
const FILLER = new Set(['the', 'my', 'a', 'an', 'page', 'pages', 'notebook', 'note', 'notes', 'his', 'your', 'our', 'of', 'for', 'on', 'in', 'to', 'and']);

function keyWords(text: string): string[] {
  return plainName(text)
    .split(' ')
    .filter((w) => w && !FILLER.has(w));
}

/**
 * The page a spoken title means. `matchName` over the titles, then a guard: a match counts only when
 * all the words that matter of one side are in the other, so "Study plan: Physics" never lands on
 * "Study plan: Operating systems" (that is a new page), while "the training page" finds "Training program".
 */
export function findPage(pages: readonly Page[], wanted: string): Match<Page> {
  const exact = pages.filter((p) => plainName(p.title) === plainName(wanted));
  if (exact.length === 1) return { kind: 'one', item: exact[0]! };
  const words = keyWords(wanted);
  if (!words.length) return { kind: 'none' };
  const m = matchName(pages, (p) => keyWords(p.title).join(' '), words.join(' '));
  if (m.kind === 'none') return m;
  const fits = (p: Page) => {
    const own = new Set(keyWords(p.title));
    const mine = new Set(words);
    return words.every((w) => own.has(w)) || [...own].every((w) => mine.has(w));
  };
  const found = m.kind === 'one' ? [m.item].filter(fits) : pages.filter((p) => m.names.includes(keyWords(p.title).join(' ')) && fits(p));
  if (found.length === 1) return { kind: 'one', item: found[0]! };
  if (found.length > 1) return { kind: 'many', names: found.map((p) => p.title).sort((a, b) => a.localeCompare(b)) };
  return { kind: 'none' };
}

async function settings(): Promise<{ rollover?: number; noMoney: boolean }> {
  const s = (await profileRepo.get())?.settings;
  return { rollover: s?.rolloverHour, noMoney: s?.excludeMoney === true };
}

/* ---------------------------------- writing ---------------------------------- */

async function writePage(e: Raw, run: PartRun): Promise<void> {
  const wanted = str(e.title, PAGE_TITLE_CHARS);
  if (!wanted) {
    run.problem('Each page needs a title; one was skipped.');
    return;
  }
  const all = [...(await pageRepo.list()), ...(await pageRepo.list({ archived: true }))];
  const m = findPage(all, wanted);
  if (m.kind === 'many') {
    run.problem(`"${wanted}" could be ${m.names.join(' or ')}; ask which, then use that exact title. Nothing was written.`);
    return;
  }
  let page = m.kind === 'one' ? m.item : undefined;
  const title = page?.title ?? wanted;

  const rawBody = typeof e.body === 'string' ? longStr(e.body, Number.MAX_SAFE_INTEGER) : undefined;
  if (given(e.body) && typeof e.body !== 'string') run.problem(`body for ${title} has to be text; it was not written.`);
  const append = boolOf(e.append) === true;
  const pin = boolOf(e.pin);
  if (given(e.pin) && pin === undefined) run.problem(`pin for ${title} is true or false; ${String(e.pin)} was not set.`);
  const summary = str(e.summary, PAGE_SUMMARY_CHARS);
  let area = undefined as ReturnType<typeof areaOfName>;
  if (given(e.area)) {
    area = areaOfName(e.area);
    if (!area) run.problem(`area for ${title} is a life area id (body, learning, work, money and the rest); ${String(e.area)} was not set.`);
  }

  const did: string[] = [];
  if (rawBody) {
    let body = rawBody;
    if (append && page) {
      body = `${page.body.trimEnd()}\n${rawBody}`;
      if (body.length > PAGE_BODY_CHARS) {
        run.problem(`${title} would pass ${PAGE_BODY_CHARS} characters with that added; nothing was added. Rewrite the page shorter, then add.`);
        return;
      }
    } else if (body.length > PAGE_BODY_CHARS) {
      body = body.slice(0, PAGE_BODY_CHARS);
      run.problem(`${title} was cut at ${PAGE_BODY_CHARS} characters (it had ${rawBody.length}); keep the page shorter or split it.`);
    }
    const wasAway = !!page?.archivedAt;
    const saved = await pageRepo.save({ title, body, summary, area, by: 'claude' });
    did.push(saved.created ? 'written' : append ? 'added to' : 'rewritten');
    if (wasAway) did.push('brought back');
    page = saved.page;
  } else if (page) {
    const changes: Parameters<typeof pageRepo.update>[1] = {};
    if (summary && summary !== page.summary) changes.summary = summary;
    if (area && area !== page.area) changes.area = area;
    if (Object.keys(changes).length) {
      page = (await pageRepo.update(page.id, changes)) ?? page;
      did.push([changes.summary ? 'summary' : '', changes.area ? 'area' : ''].filter(Boolean).join(' and ') + ' changed');
    }
    if (page.archivedAt && (did.length || pin !== undefined)) {
      await pageRepo.restore(page.id);
      did.push('brought back');
    }
  } else {
    if (pin !== undefined || summary || area) run.problem(`There is no page called ${wanted}; a new page needs a body.`);
    else run.problem(`${wanted}: a page needs a body (or pin, summary or area for one that exists); nothing was written.`);
    return;
  }

  if (pin !== undefined && !!page.pinned !== pin) {
    await pageRepo.update(page.id, { pinned: pin });
    did.push(pin ? 'pinned' : 'unpinned');
  }
  if (did.length) run.keep(`${page.title}, ${did.join(', ')}`);
  else if (!rawBody && pin !== undefined) run.keep(`${page.title}, already ${pin ? 'pinned' : 'unpinned'}`);
  else if (!rawBody) run.problem(`${page.title}: nothing to change; give body to rewrite it.`);
}

async function runPages(input: Raw, run: PartRun): Promise<void> {
  if (given(input.pages)) {
    const raw = Array.isArray(input.pages) ? input.pages : obj(input.pages) ? [input.pages] : [];
    const items = list(raw);
    if (!items.length) run.problem('pages is a list of pages, each with a title and a body; nothing was written.');
    if (items.length > PAGES_MAX) run.problem(`Only ${PAGES_MAX} pages a call; the last ${items.length - PAGES_MAX} were not written.`);
    for (const e of items.slice(0, PAGES_MAX)) await writePage(e, run);
  }
  if (given(input.dropPages)) {
    const titles = typeof input.dropPages === 'string' ? strings([input.dropPages], PAGE_TITLE_CHARS) : strings(input.dropPages, PAGE_TITLE_CHARS);
    if (!titles.length) run.problem('dropPages is a list of page titles; nothing was put away.');
    if (titles.length > DROP_MAX) run.problem(`Only ${DROP_MAX} pages put away a call; the last ${titles.length - DROP_MAX} stayed.`);
    for (const t of titles.slice(0, DROP_MAX)) {
      const active = await pageRepo.list();
      const m = findPage(active, t);
      if (m.kind === 'many') run.problem(`"${t}" could be ${m.names.join(' or ')}; ask which. Nothing was put away.`);
      else if (m.kind === 'none') run.problem(`No page called ${t} to put away.${active.length ? ` Pages: ${active.map((p) => p.title).join(', ')}.` : ''}`);
      else {
        await pageRepo.archive(m.item.id);
        run.keep(`${m.item.title}, put away`);
      }
    }
  }
}

/* ---------------------------------- reading ---------------------------------- */

/** "written by him 3 days ago" or "written by you (Claude) today". */
function whoWhen(p: Page, today: string, rollover?: number): string {
  return `written by ${p.by === 'you' ? 'him' : 'you (Claude)'} ${agoLabel(writtenAtOf(p), today, rollover)}`;
}

function lineOf(p: Page, today: string, rollover?: number): string {
  const bits = [p.area, whoWhen(p, today, rollover)].filter(Boolean).join(', ');
  return `- ${p.title} (${bits})${p.summary ? `: ${p.summary}` : ''}`;
}

async function lookPage(input: Raw, at: { date: string }): Promise<string> {
  const { rollover, noMoney } = await settings();
  const visible = (ps: Page[]) => ps.filter((p) => !(noMoney && p.area === 'money'));
  const active = visible(await pageRepo.list());
  const away = visible(await pageRepo.list({ archived: true }));
  const name = str(input.name, PAGE_TITLE_CHARS);
  if (!name) {
    if (!active.length && !away.length) return 'No pages yet. Write one with remember pages.';
    const lines = [`Pages (${active.length}), pinned first, then the most recently written:`, ...active.map((p) => `${lineOf(p, at.date, rollover)}${p.pinned ? ' [pinned]' : ''}`)];
    if (away.length) lines.push(`Put away: ${away.map((p) => p.title).join(', ')}.`);
    return lines.join('\n');
  }
  let m = findPage(active, name);
  if (m.kind === 'none') m = findPage(away, name);
  if (m.kind === 'many') throw new Error(`"${name}" could be ${m.names.join(' or ')}. Ask which.`);
  if (m.kind === 'none') {
    const hidden = noMoney && findPage(await pageRepo.list(), name).kind === 'one';
    if (hidden) throw new Error(`That page is about money, which this game leaves out.`);
    throw new Error(`No page called "${name}".${active.length ? ` Pages: ${active.map((p) => p.title).join(', ')}.` : ' There are no pages yet.'}`);
  }
  const p = m.item;
  const flags = [p.pinned ? 'pinned' : '', p.area ? `area ${p.area}` : '', p.archivedAt ? 'put away' : ''].filter(Boolean).join(', ');
  const head = [`# ${p.title}${flags ? ` (${flags})` : ''}`, `${whoWhen(p, at.date, rollover).replace(/^w/, 'W')}.`];
  if (p.by === 'you') head.push('He edited this himself: it is the truth. Build on his text.');
  if (p.summary) head.push(`Summary: ${p.summary}`);
  return `${head.join('\n')}\n\n${p.body}`;
}

/** The notebook block of the prompt: pinned pages whole within a budget, then one line per other page. */
export async function notebookContext(at: { date: string }): Promise<string | undefined> {
  // Both reads at once: this runs for every message, so it stays one round.
  const [{ rollover, noMoney }, pages] = await Promise.all([settings(), pageRepo.list()]);
  const all = pages.filter((p) => !(noMoney && p.area === 'money'));
  if (!all.length) return undefined;
  const pinned = all.filter((p) => p.pinned).sort(byWritten);
  const rest = all.filter((p) => !p.pinned).sort(byWritten);
  const out = ['## Notebook', 'Pages you keep for him. Rewrite one by its exact title; never start a second page on the same subject.'];
  let left = PINNED_BUDGET;
  for (const p of pinned) {
    const who = whoWhen(p, at.date, rollover);
    let body = p.body;
    if (body.length > left) {
      const room = Math.max(0, left - CUT_NOTE.length - 1);
      const cut = body.slice(0, room);
      const atLine = cut.lastIndexOf('\n');
      body = `${(atLine > room / 2 ? cut.slice(0, atLine) : cut).trimEnd()}${room ? '\n' : ''}${CUT_NOTE}`;
    }
    left = Math.max(0, left - body.length);
    out.push('', `### ${p.title} (pinned, ${[p.area, who].filter(Boolean).join(', ')})`, body);
  }
  if (rest.length) {
    if (pinned.length) out.push('');
    out.push(pinned.length ? 'Other pages (look page with the title to read one):' : 'Pages (look page with the title to read one):');
    for (const p of rest.slice(0, CONTEXT_LINES)) out.push(lineOf(p, at.date, rollover));
    if (rest.length > CONTEXT_LINES) out.push(`- and ${rest.length - CONTEXT_LINES} more: look page for the list.`);
  }
  return out.join('\n');
}

const RULES = `- A page is for anything he will follow or look up for weeks: a training program, what he takes, a study plan, a money plan, rules he set for himself, a list he keeps (leads, books to read, things to buy). Not for facts about his life (the mind web), not for goals, routines or the timetable (propose), not for dates (coming up), not for numbers over time (trackers), not for today (log).
- One page per subject. Rewrite the page when the plan changes; never start a second page on the same thing. When he asks for a plan, give the short answer in the talk and keep the full plan in the page: do not paste the page into the talk.
- A page he edited himself is the truth: build on his text, do not restore yours. Read a page with look before relying on a detail you cannot see in the prompt, and before rewriting a page you cannot see whole.
- Pin only what every talk needs: his own rules, and what he takes. Unpin when it stops mattering.
- Write pages for him to read on a phone: short headings, short lines, numbers and times, no essays.
- "What I take" (supplements, skincare, anything prescribed): the name, the amount as the label or the prescription states it, when, why, and since when. One change at a time. You are not his doctor: anything new that is more than an ordinary supplement, any symptom, and anything prescribed goes to a doctor or pharmacist, and you say so plainly. Record prescribed items exactly as he gives them and never suggest changing them.`;

const TOOL_NOTES = `remember: pages [{title, body, summary, area, pin, append}]: the notebook, up to ${PAGES_MAX} pages a call. title finds the page (use the exact title from "Notebook"; a new title starts a new page). body is markdown, the whole new text of the page; it replaces the old text, so send all of it. summary is one line of what the page holds; area is a life area id. pin true keeps the whole page in every prompt, false unpins. append true adds body to the end of the page instead (one more log line or table row), so a long page is not sent again. An item with only pin, summary or area changes an existing page. Pages are cut at ${PAGE_BODY_CHARS} characters.
remember: dropPages [titles]: put pages away (kept, and he can bring them back).
look page (name): one page whole, who wrote it last and when; without name, one line per page.`;

export const notebookPart: AssistantPart = {
  id: 'notebook',
  shelf: { label: 'Notebook', path: '/notebook' },
  fields: {
    remember: {
      pages: { type: 'array', items: { type: 'object' } },
      dropPages: { type: 'array', items: { type: 'string' } },
    },
  },
  run: { remember: runPages },
  looks: { page: lookPage },
  screens: { notebook: { path: '/notebook', label: 'the notebook' } },
  describe: { remember: 'pages writes or rewrites notebook pages by title (a program, what he takes, a study plan); dropPages puts pages away.' },
  toolNotes: TOOL_NOTES,
  rules: { title: 'Your notebook', body: RULES },
  context: notebookContext,
  examples: {
    setup: async () => {
      await pageRepo.save({ title: 'Old split', body: '- Bro split, five days.', by: 'claude' });
      await pageRepo.save({ title: 'What I take', body: '- Creatine 5 g, morning.', by: 'claude' });
    },
    remember: {
      pages: [
        { title: 'Training program', body: '## Split\n- Mon, Thu: push', summary: 'Five-day push pull legs.', area: 'body', pin: false },
        { title: 'What I take', body: '- Vitamin D3 1000 IU, with lunch, since Nov.', append: true, pin: true },
      ],
      dropPages: ['Old split'],
    },
    looks: [{ what: 'page' }, { what: 'page', name: 'What I take' }],
  },
};
