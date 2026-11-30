import { beforeEach, describe, expect, it } from 'vitest';
import { db } from '@/data/db';
import { PAGE_BODY_CHARS, pageRepo } from '@/data/pageRepo';
import { profileRepo, resetAll } from '@/data/repo';
import type { PartRun } from '@/features/console/partTypes';
import type { Raw } from '@/features/console/raw';
import { addDays } from '@/lib/dates';
import { agoLabel } from './format';
import { CONTEXT_LINES, CUT_NOTE, PAGES_MAX, PINNED_BUDGET, findPage, notebookPart } from './part';

const today = '2026-11-26';

function runner() {
  const kept: string[] = [];
  const problems: string[] = [];
  const run: PartRun = { date: today, now: new Date(`${today}T12:00:00`), keep: (t) => kept.push(t), problem: (t) => problems.push(t) };
  return { kept, problems, go: (input: Raw) => notebookPart.run!.remember!(input, run) };
}

const look = (input: Raw) => notebookPart.looks!.page!(input, { date: today });
const context = () => notebookPart.context!({ date: today, now: new Date(`${today}T12:00:00`) });

/** A page written `days` ago (noon local time). */
async function aged(title: string, days: number) {
  const p = (await pageRepo.byTitle(title))!;
  const iso = new Date(`${addDays(today, -days)}T12:00:00`).toISOString();
  await db.pages.put({ ...p, writtenAt: iso, updatedAt: iso });
}

beforeEach(async () => {
  await resetAll();
  await profileRepo.ensure('Jai');
});

describe('remember pages', () => {
  it('does nothing without its fields', async () => {
    const r = runner();
    await r.go({ facts: [] });
    expect(r.kept).toEqual([]);
    expect(r.problems).toEqual([]);
  });

  it('writes a new page with its summary, area and pin', async () => {
    const r = runner();
    await r.go({ pages: [{ title: 'Training program', body: '## Split\r\n- Mon: push\n\n\n\n- Tue: pull', summary: 'Five-day split.', area: 'Body', pin: 'yes' }] });
    expect(r.kept).toEqual(['Training program, written, pinned']);
    expect(r.problems).toEqual([]);
    const [p] = await pageRepo.list();
    expect(p).toMatchObject({ title: 'Training program', body: '## Split\n- Mon: push\n\n- Tue: pull', summary: 'Five-day split.', area: 'body', pinned: true, by: 'claude' });
  });

  it('rewrites the page a loose title means instead of making a second one', async () => {
    await pageRepo.save({ title: 'Training program', body: 'old', summary: 'The split.', by: 'you' });
    const r = runner();
    await r.go({ pages: [{ title: 'the training page', body: '- Incline press instead of dips' }] });
    expect(r.kept).toEqual(['Training program, rewritten']);
    const all = await pageRepo.list();
    expect(all).toHaveLength(1);
    expect(all[0]).toMatchObject({ title: 'Training program', body: '- Incline press instead of dips', summary: 'The split.', by: 'claude' });
  });

  it('a title that only shares words is a new page; an ambiguous one is asked about', async () => {
    await pageRepo.save({ title: 'Study plan: Operating systems', body: 'os', by: 'claude' });
    await pageRepo.save({ title: 'Study plan: Maths', body: 'maths', by: 'claude' });
    const r = runner();
    await r.go({ pages: [{ title: 'Study plan: Physics', body: 'physics' }, { title: 'study plan', body: 'x' }] });
    expect(r.kept).toEqual(['Study plan: Physics, written']);
    expect(r.problems).toEqual(['"study plan" could be Study plan: Maths or Study plan: Operating systems or Study plan: Physics; ask which, then use that exact title. Nothing was written.']);
    expect(await pageRepo.list()).toHaveLength(3);
  });

  it('append adds to the end, and refuses to overflow the page', async () => {
    await pageRepo.save({ title: 'Agency leads', body: '| Lead | Stage |\n| --- | --- |\n| Cafe | Cold |', by: 'you' });
    const r = runner();
    await r.go({ pages: [{ title: 'Agency leads', body: '| Gym | Proposal sent |', append: true }] });
    expect(r.kept).toEqual(['Agency leads, added to']);
    expect((await pageRepo.byTitle('Agency leads'))!.body).toBe('| Lead | Stage |\n| --- | --- |\n| Cafe | Cold |\n| Gym | Proposal sent |');
    await r.go({ pages: [{ title: 'Agency leads', body: 'x'.repeat(PAGE_BODY_CHARS), append: true }] });
    expect(r.problems[0]).toMatch(/would pass 8000 characters/);
    expect((await pageRepo.byTitle('Agency leads'))!.body).toMatch(/Gym \| Proposal sent \|$/);
    // append on a page that is not there starts it
    await r.go({ pages: [{ title: 'Books to read', body: '- Deep Work', append: true }] });
    expect(r.kept.at(-1)).toBe('Books to read, written');
  });

  it('pins and unpins a page without rewriting it, and says so', async () => {
    await pageRepo.save({ title: 'What I take', body: '- Creatine 5 g', by: 'you' });
    await aged('What I take', 3);
    const r = runner();
    await r.go({ pages: [{ title: 'What I take', pin: true }] });
    await r.go({ pages: [{ title: 'what i take', pin: true }] });
    await r.go({ pages: [{ title: 'What I take', pin: false }] });
    expect(r.kept).toEqual(['What I take, pinned', 'What I take, already pinned', 'What I take, unpinned']);
    const p = (await pageRepo.byTitle('What I take'))!;
    expect(p).toMatchObject({ pinned: false, by: 'you', body: '- Creatine 5 g' });
    expect(agoLabel(p.writtenAt!, today)).toBe('3 days ago');
  });

  it('cuts a long body and says it was cut', async () => {
    const r = runner();
    await r.go({ pages: [{ title: 'Long', body: 'y'.repeat(PAGE_BODY_CHARS + 50) }] });
    expect((await pageRepo.byTitle('Long'))!.body).toHaveLength(PAGE_BODY_CHARS);
    expect(r.kept).toEqual(['Long, written']);
    expect(r.problems).toEqual([`Long was cut at ${PAGE_BODY_CHARS} characters (it had ${PAGE_BODY_CHARS + 50}); keep the page shorter or split it.`]);
  });

  it('reports bad input in plain sentences', async () => {
    const r = runner();
    await r.go({ pages: [{ body: 'no title' }, { title: 'Nothing here' }, { title: 'Bad', body: 'b', area: 'space', pin: 'maybe' }] });
    expect(r.kept).toEqual(['Bad, written']);
    expect(r.problems).toEqual([
      'Each page needs a title; one was skipped.',
      'Nothing here: a page needs a body (or pin, summary or area for one that exists); nothing was written.',
      'pin for Bad is true or false; maybe was not set.',
      'area for Bad is a life area id (body, learning, work, money and the rest); space was not set.',
    ]);
    const r2 = runner();
    await r2.go({ pages: 'oops' });
    expect(r2.problems).toEqual(['pages is a list of pages, each with a title and a body; nothing was written.']);
    const r3 = runner();
    await r3.go({ pages: Array.from({ length: PAGES_MAX + 2 }, (_, i) => ({ title: `P${i}`, body: 'b' })) });
    expect(r3.kept).toHaveLength(PAGES_MAX);
    expect(r3.problems).toEqual([`Only ${PAGES_MAX} pages a call; the last 2 were not written.`]);
  });

  it('dropPages puts a page away, and a rewrite brings it back', async () => {
    await pageRepo.save({ title: 'Old split', body: 'bro split', by: 'claude' });
    const r = runner();
    await r.go({ dropPages: ['the old split', 'Nope'] });
    expect(r.kept).toEqual(['Old split, put away']);
    expect(r.problems).toEqual(['No page called Nope to put away.']);
    expect(await pageRepo.list()).toHaveLength(0);
    expect(await pageRepo.list({ archived: true })).toHaveLength(1);
    await r.go({ pages: [{ title: 'Old split', body: 'back' }] });
    expect(r.kept.at(-1)).toBe('Old split, rewritten, brought back');
    expect(await pageRepo.list()).toHaveLength(1);
  });

  it('dropPages with an ambiguous title asks', async () => {
    await pageRepo.save({ title: 'Study plan: Maths', body: 'm', by: 'claude' });
    await pageRepo.save({ title: 'Study plan: OS', body: 'o', by: 'claude' });
    const r = runner();
    await r.go({ dropPages: ['study plan'] });
    expect(r.kept).toEqual([]);
    expect(r.problems).toEqual(['"study plan" could be Study plan: Maths or Study plan: OS; ask which. Nothing was put away.']);
  });
});

describe('findPage', () => {
  it('prefers the exact title and ignores filler words', async () => {
    await pageRepo.save({ title: 'Training', body: 'a', by: 'claude' });
    await pageRepo.save({ title: 'Training program', body: 'b', by: 'claude' });
    const pages = await pageRepo.list();
    expect(findPage(pages, 'training')).toMatchObject({ kind: 'one', item: { title: 'Training' } });
    expect(findPage(pages, 'my training program page')).toMatchObject({ kind: 'one', item: { title: 'Training program' } });
    expect(findPage(pages, 'the page')).toEqual({ kind: 'none' });
  });
});

describe('look page', () => {
  it('lists the pages, and reads one whole with who wrote it', async () => {
    expect(await look({ what: 'page' })).toBe('No pages yet. Write one with remember pages.');
    await pageRepo.save({ title: 'Agency leads', body: '| Lead |\n| --- |\n| Cafe |', summary: 'Who is in talks.', area: 'work', by: 'you' });
    await pageRepo.save({ title: 'Old', body: 'o', by: 'claude' });
    await aged('Old', 0);
    await pageRepo.archive((await pageRepo.byTitle('Old'))!.id);
    await aged('Agency leads', 2);
    expect(await look({ what: 'page' })).toBe(['Pages (1), pinned first, then the most recently written:', '- Agency leads (work, written by him 2 days ago): Who is in talks.', 'Put away: Old.'].join('\n'));
    expect(await look({ what: 'page', name: 'leads' })).toBe(
      ['# Agency leads (area work)', 'Written by him 2 days ago.', 'He edited this himself: it is the truth. Build on his text.', 'Summary: Who is in talks.', '', '| Lead |\n| --- |\n| Cafe |'].join('\n'),
    );
    expect(await look({ what: 'page', name: 'old' })).toMatch(/^# Old \(put away\)\nWritten by you \(Claude\) today\./);
    await expect(look({ what: 'page', name: 'Physics' })).rejects.toThrow('No page called "Physics". Pages: Agency leads.');
  });

  it('leaves money pages out when the game leaves money out', async () => {
    await pageRepo.save({ title: 'Money plan', body: 'Save 20k', area: 'money', by: 'claude' });
    const p = (await profileRepo.get())!;
    await db.profile.put({ ...p, settings: { ...p.settings, excludeMoney: true } });
    expect(await look({ what: 'page' })).toBe('No pages yet. Write one with remember pages.');
    await expect(look({ what: 'page', name: 'Money plan' })).rejects.toThrow('about money');
    expect(await context()).toBeUndefined();
  });
});

describe('the notebook context', () => {
  it('is undefined with no pages', async () => {
    expect(await context()).toBeUndefined();
  });

  it('gives pinned pages whole, newest first, then one line for each other page', async () => {
    await pageRepo.save({ title: 'My rules', body: '- Asleep by 00:30', by: 'you' });
    await pageRepo.save({ title: 'What I take', body: '- Creatine 5 g, morning', area: 'body', by: 'claude' });
    await pageRepo.save({ title: 'Agency leads', body: 'table', summary: 'Who is in talks.', area: 'work', by: 'you' });
    for (const t of ['My rules', 'What I take']) await pageRepo.update((await pageRepo.byTitle(t))!.id, { pinned: true });
    await aged('My rules', 5);
    await aged('What I take', 1);
    await aged('Agency leads', 0);
    expect(await context()).toBe(
      [
        '## Notebook',
        'Pages you keep for him. Rewrite one by its exact title; never start a second page on the same subject.',
        '',
        '### What I take (pinned, body, written by you (Claude) yesterday)',
        '- Creatine 5 g, morning',
        '',
        '### My rules (pinned, written by him 5 days ago)',
        '- Asleep by 00:30',
        '',
        'Other pages (look page with the title to read one):',
        '- Agency leads (work, written by him today): Who is in talks.',
      ].join('\n'),
    );
  });

  it('keeps pinned bodies within the budget, cutting the page that does not fit', async () => {
    const line = 'Line of the training program, sets and reps.\n';
    await pageRepo.save({ title: 'Big', body: line.repeat(30), by: 'claude' });
    await pageRepo.save({ title: 'Bigger', body: line.repeat(30), by: 'claude' });
    for (const t of ['Big', 'Bigger']) await pageRepo.update((await pageRepo.byTitle(t))!.id, { pinned: true });
    await aged('Big', 2);
    const md = (await context())!;
    const [, first, second] = md.split(/^### .*$/m);
    expect(md.indexOf('### Bigger')).toBeLessThan(md.indexOf('### Big '));
    expect(first!.trim()).toBe(line.repeat(30).trim());
    expect(second!.trim().endsWith(CUT_NOTE)).toBe(true);
    expect(first!.trim().length + second!.trim().length).toBeLessThanOrEqual(PINNED_BUDGET + 2);
  });

  it('stops at 20 lines and says how many more', async () => {
    for (let i = 0; i < CONTEXT_LINES + 6; i++) await pageRepo.save({ title: `Page ${i}`, body: 'b', by: 'claude' });
    const md = (await context())!;
    expect(md.split('\n').filter((l) => l.startsWith('- Page'))).toHaveLength(CONTEXT_LINES);
    expect(md).toMatch(/- and 6 more: look page for the list\.$/);
  });
});
