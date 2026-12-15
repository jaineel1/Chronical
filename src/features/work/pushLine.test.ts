import { beforeEach, describe, expect, it } from 'vitest';
import { db } from '@/data/db';
import { projectRepo } from '@/data/projectRepo';
import { cleanRepo, pushRepo, summarise } from '@/data/pushRepo';
import { noteRepo, profileRepo, resetAll } from '@/data/repo';
import { parseTalk, serializeTalk, unfiledJots } from '@/lib/prompt/talk';
import { filePushJots } from './pushJots';
import { buildDigest } from '@/data/hostDigest';
import { workContext, workPart } from './part';
import { applyPushLine, parsePushLine } from './pushLine';

const TODAY = '2026-12-15';
const at = { date: TODAY, now: new Date('2026-12-15T12:00:00') };

beforeEach(async () => {
  await resetAll();
  await profileRepo.ensure('Jai');
});

describe('a push line', () => {
  it('is read: day, repository, commits, and what they say', () => {
    expect(parsePushLine('push 2026-12-14 jaineel1/carecaysuite 9 | feat(ceramic): deal pricing; fix(build): type-check', TODAY)).toEqual({
      date: '2026-12-14',
      repo: 'jaineel1/carecaysuite',
      commits: 9,
      text: 'feat(ceramic): deal pricing; fix(build): type-check',
    });
    expect(parsePushLine('Push 2026-12-15 https://github.com/jaineel1/carecaysuite.git 1', TODAY)).toEqual({ date: '2026-12-15', repo: 'jaineel1/carecaysuite', commits: 1 });
  });

  it('is not ours when it does not start with push, and refused when it cannot be read', () => {
    expect(parsePushLine('pushed the car to the garage', TODAY)).toBeNull();
    expect(parsePushLine('remember to push the release', TODAY)).toBeNull();
    expect(parsePushLine('push yesterday a/b 3', TODAY)).toBeNull();
    expect(parsePushLine('push the meeting to Friday', TODAY)).toBeNull();
    for (const bad of ['push 2026-12-14', 'push 2026-12-16 a/b 3', 'push 2026-12-14 notarepo 3', 'push 2026-12-14 a/b 0', 'push 2026-12-14 a/b many', 'push 2020-01-01 a/b 3', 'push 2026-13-40 a/b 3']) {
      expect(parsePushLine(bad, TODAY), bad).toBe('refused');
    }
    expect(cleanRepo('a b/c')).toBeUndefined();
  });

  it('files under the project that has the repository, its link or its name, and makes one only when none does', async () => {
    const byLink = await projectRepo.add({ name: 'Showroom site', link: 'https://github.com/jaineel1/Carecay-website' });
    const byName = await projectRepo.add({ name: 'Carecay Suite', client: 'Carecay' });
    expect(await applyPushLine('push 2026-12-14 jaineel1/carecaysuite 9 | feat: one; fix: two', { today: TODAY })).toEqual({ ok: true, project: 'Carecay Suite', changed: true });
    expect(await applyPushLine('push 2026-12-13 jaineel1/carecay-website 2', { today: TODAY })).toMatchObject({ project: 'Showroom site' });
    expect(await applyPushLine('push 2026-12-12 jaineel1/chronical 4 | feat: micros', { today: TODAY })).toMatchObject({ project: 'chronical' });
    expect((await db.projects.toArray()).map((p) => [p.name, p.repo]).sort()).toEqual([
      ['Carecay Suite', 'jaineel1/carecaysuite'],
      ['Showroom site', 'jaineel1/carecay-website'],
      ['chronical', 'jaineel1/chronical'],
    ]);
    expect((await db.projects.toArray()).find((x) => x.name === 'chronical')?.link).toBe('https://github.com/jaineel1/chronical');
    expect((await pushRepo.forProject(byName.id)).map((p) => [p.date, p.commits, p.text])).toEqual([['2026-12-14', 9, 'feat: one; fix: two']]);
    expect(await pushRepo.forProject(byLink.id)).toHaveLength(1);
  });

  it('the same day sent again replaces its row, and an unchanged one changes nothing', async () => {
    await applyPushLine('push 2026-12-14 a/suite 3 | one', { today: TODAY });
    expect(await applyPushLine('push 2026-12-14 a/suite 3 | one', { today: TODAY })).toMatchObject({ changed: false });
    expect(await applyPushLine('push 2026-12-14 A/Suite 5 | one; two', { today: TODAY })).toMatchObject({ changed: true });
    const rows = await db.pushes.toArray();
    expect(rows.map((p) => [p.commits, p.text])).toEqual([[5, 'one; two']]);
    expect(await db.projects.count()).toBe(1);
    expect(await applyPushLine('push 2026-12-14 nonsense', { today: TODAY })).toEqual({ ok: false });
    expect(await applyPushLine('push nonsense', { today: TODAY })).toBeNull();
    expect(await applyPushLine('Had dal rice', { today: TODAY })).toBeNull();
  });

  it('push lines an older build kept as jots are filed and taken out of the talk; his own jots stay', async () => {
    const text = serializeTalk([
      { who: 'you', text: 'Morning' },
      { who: 'gm', text: 'Morning. What is first?' },
      { who: 'you', text: 'push 2026-12-14 jaineel1/carecaysuite 9 | feat: one; fix: two', jot: true },
      { who: 'you', text: 'lunch 2 roti dal', jot: true },
      { who: 'you', text: 'push 2026-12-12 jaineel1/carecaysuite 4', jot: true },
      { who: 'you', text: 'push it harder tomorrow', jot: true },
    ]);
    await noteRepo.add(TODAY, 'rant', text);
    await noteRepo.add('2026-12-14', 'rant', serializeTalk([{ who: 'you', text: 'push 2026-12-11 jaineel1/carecaysuite 3 | perf: faster pages', jot: true }]));
    expect(await filePushJots(TODAY)).toBe(3);
    expect((await db.pushes.orderBy('date').toArray()).map((p) => [p.date, p.commits])).toEqual([['2026-12-11', 3], ['2026-12-12', 4], ['2026-12-14', 9]]);
    const left = parseTalk((await noteRepo.forDate(TODAY))[0]!.text);
    expect(left.map((t) => t.text)).toEqual(['Morning', 'Morning. What is first?', 'lunch 2 roti dal', 'push it harder tomorrow']);
    expect(unfiledJots(left).map((t) => t.text)).toEqual(['lunch 2 roti dal', 'push it harder tomorrow']);
    expect(parseTalk((await noteRepo.forDate('2026-12-14'))[0]!.text)).toEqual([]);
    // Nothing left to take: nothing is written.
    const before = (await noteRepo.forDate(TODAY))[0]!.updatedAt;
    expect(await filePushJots(TODAY)).toBe(0);
    expect((await noteRepo.forDate(TODAY))[0]!.updatedAt).toBe(before);
  });

  it('reaches the Work context, a look, and the digest', async () => {
    const p = await projectRepo.add({ name: 'Carecay Suite', client: 'Carecay' });
    await applyPushLine('push 2026-12-08 jaineel1/carecaysuite 14 | old week', { today: TODAY });
    await applyPushLine('push 2026-12-12 jaineel1/carecaysuite 4 | feat(new-car): compact Add Inquiry', { today: TODAY });
    await applyPushLine('push 2026-12-14 jaineel1/carecaysuite 9 | feat(ceramic): deal pricing with two-way GST', { today: TODAY });
    expect(summarise(await pushRepo.forProject(p.id), TODAY)).toMatchObject({ week: 13, days: 2 });
    const ctx = (await workContext(at))!;
    expect(ctx).toContain('Pushed code, Carecay Suite: 13 commits in 7 days; last Mon 14 Dec, 9 commits: feat(ceramic): deal pricing with two-way GST');
    const look = await workPart.looks!.work!({ what: 'work', name: 'Carecay Suite' }, at);
    expect(look).toContain('Pushed code (jaineel1/carecaysuite), 13 commits in the last 7 days:');
    expect(look).toContain('- Mon 14 Dec: 9 commits: feat(ceramic): deal pricing with two-way GST');
    expect(look.indexOf('Mon 14 Dec: 9')).toBeLessThan(look.indexOf('Tue 8 Dec: 14'));
    const digest = await buildDigest(new Date('2026-12-15T12:00:00'));
    expect(digest?.code).toEqual(['Carecay Suite: 9 commits Mon 14 Dec, 13 in 7 days']);
  });
});
