import { beforeEach, describe, expect, it } from 'vitest';
import { db } from '@/data/db';
import { pageRepo } from '@/data/pageRepo';
import { dayLogRepo, mealRepo, noteRepo, profileRepo, resetAll, routineLogRepo, routineRepo, stamp } from '@/data/repo';
import { trackerRepo } from '@/data/trackerRepo';
import type { Photo, Routine } from '@/data/types';
import { PARTS, runParts } from '@/features/console/parts';
import { TALK_NOTE_TITLE } from '@/lib/prompt/talk';
import { bluntRule, CHECKS_CONTEXT_CHARS, coachPart } from './part';
import { INSTAGRAM, TIPS_TITLE } from './phone';
import { readChecks, setWeight } from './read';

const TODAY = '2026-12-01';
const YESTERDAY = '2026-11-30';
const at = { date: TODAY, now: new Date('2026-12-01T12:00:00') };

async function log(input: Record<string, unknown>) {
  return runParts('log', input, at, [coachPart]);
}

function routine(name: string): Promise<Routine> {
  return routineRepo.create({ name, pillar: 'BODY', subStat: 'Strength', weight: 1, days: [], upside: '', cost: '', streak: 0, shields: 1, archived: false, sortOrder: 1 });
}

const stateOf = async (date: string, id: string) => (await readChecks(date, at.now, 4)).find((c) => c.id === id)?.state;

beforeEach(async () => {
  await resetAll();
  await profileRepo.ensure('Jai');
});

describe('coachPart', () => {
  it('is registered', () => {
    expect(PARTS).toContain(coachPart);
  });

  it('does nothing when none of its fields is given', async () => {
    const r = await log({ notes: ['x'] });
    expect(r.kept).toEqual([]);
    expect(r.problems).toEqual([]);
  });

  it('ticks supplements on the day log when no routine is named for them', async () => {
    const r = await log({ checks: { suppAm: true } });
    expect(r.kept.map((k) => k.text)).toEqual(['Morning supplements taken']);
    expect((await dayLogRepo.get(TODAY))?.checks).toEqual({ suppAm: true });
    expect(await stateOf(TODAY, 'suppAm')).toBe('done');
    await log({ checks: { suppAm: false } });
    expect(await stateOf(TODAY, 'suppAm')).toBe('missed');
  });

  it('ticks a supplement routine when there is one for that slot', async () => {
    const r = await routine('Night supplements');
    await log({ checks: { suppPm: 'yes' } });
    expect((await routineLogRepo.get(r.id, TODAY))?.done).toBe(true);
    expect((await dayLogRepo.get(TODAY))?.checks).toBeUndefined();
    expect(await stateOf(TODAY, 'suppPm')).toBe('done');
  });

  it('refuses bad checks input with a sentence', async () => {
    expect((await log({ checks: 'yes' })).problems[0]).toMatch(/object/);
    expect((await log({ checks: {} })).problems[0]).toMatch(/suppAm or suppPm/);
    expect((await log({ checks: { suppAm: 'maybe' } })).problems[0]).toMatch(/true or false/);
  });

  it('files a screenshot: total on the day log, apps as trackers, lower is better, tips page once', async () => {
    const r = await log({ phoneUse: { date: 'yesterday', totalMin: 312, apps: [{ name: 'insta', min: 104 }, { name: 'YouTube', min: 50 }], pickups: 88 } });
    expect(r.problems).toEqual([]);
    expect((await dayLogRepo.get(YESTERDAY))?.screenMin).toBe(312);
    const insta = (await trackerRepo.byName(INSTAGRAM))!;
    expect(insta).toMatchObject({ unit: 'min', better: 'down', area: 'attention' });
    expect((await trackerRepo.entries(insta.id)).map((e) => [e.date, e.value])).toEqual([[YESTERDAY, 104]]);
    expect(r.kept.map((k) => k.text)).toContain(`Notebook page "${TIPS_TITLE}"`);
    expect((await pageRepo.byTitle(TIPS_TITLE))?.body).toContain('Grayscale after 21:00');
    // The same day again replaces, never adds; the page is not made twice.
    const again = await log({ phoneUse: { date: YESTERDAY, apps: [{ name: 'Instagram', min: 120 }] } });
    expect((await trackerRepo.entries(insta.id)).map((e) => e.value)).toEqual([120]);
    expect(again.kept.map((k) => k.text)).not.toContain(`Notebook page "${TIPS_TITLE}"`);
    expect(await stateOf(YESTERDAY, 'screen')).toBe('done');
  });

  it('refuses a future or old date, the total sent as an app, and bad numbers', async () => {
    expect((await log({ phoneUse: { date: 'tomorrow', totalMin: 10 } })).problems[0]).toMatch(/last 7 days/);
    expect((await log({ phoneUse: { date: '2026-11-01', totalMin: 10 } })).problems[0]).toMatch(/last 7 days/);
    expect((await log({ phoneUse: { apps: [{ name: 'Screen time', min: 300 }] } })).problems[0]).toMatch(/totalMin/);
    expect((await log({ phoneUse: { totalMin: 5000 } })).problems[0]).toMatch(/0 to 1440/);
    expect((await log({ phoneUse: { apps: [{ name: 'Instagram' }] } })).problems[0]).toMatch(/name and min/);
    expect(await pageRepo.byTitle(TIPS_TITLE)).toBeUndefined();
  });
});

describe('bed and wake times', () => {
  it('keeps both for last night and fills sleep hours across midnight', async () => {
    const r = await log({ bed: '11:40pm', wake: '7:10' });
    expect(r.problems).toEqual([]);
    expect(r.kept.map((k) => k.text)).toEqual(['Sleep last night: bed 23:40, up 07:10 (7.5 h)']);
    expect(await dayLogRepo.get(TODAY)).toMatchObject({ bedAt: '23:40', wakeAt: '07:10', sleepHours: 7.5 });
    const sleep = (await readChecks(TODAY, at.now, 4)).find((c) => c.id === 'sleep')!;
    expect(sleep).toMatchObject({ state: 'done', value: '7.5 h, 23:40 to 07:10' });
    // A later correction moves the filled number with it.
    await log({ bed: '1am' });
    expect((await dayLogRepo.get(TODAY))?.sleepHours).toBe(6.17);
  });

  it('never writes over sleep hours he gave', async () => {
    await dayLogRepo.update(TODAY, { sleepHours: 6 });
    await log({ bed: '23:00', wake: '07:00' });
    expect(await dayLogRepo.get(TODAY)).toMatchObject({ sleepHours: 6, bedAt: '23:00', wakeAt: '07:00' });
  });

  it('counts the times alone as sleep done', async () => {
    await dayLogRepo.update(TODAY, { bedAt: '23:00', wakeAt: '23:30' });
    expect((await readChecks(TODAY, at.now, 4)).find((c) => c.id === 'sleep')).toMatchObject({ state: 'done', value: '23:00 to 23:30' });
  });

  it('a bed time said alone in the evening is tonight', async () => {
    const r = await runParts('log', { bed: '23:30' }, { date: TODAY, now: new Date('2026-12-01T23:00:00') }, [coachPart]);
    expect(r.kept.map((k) => k.text)).toEqual(['Sleep tonight: bed 23:30']);
    expect((await dayLogRepo.get('2026-12-02'))?.bedAt).toBe('23:30');
  });

  it('refuses what is not a time and keeps the other', async () => {
    const r = await log({ bed: 'late', wake: '7' });
    expect(r.problems[0]).toMatch(/bed is a clock time/);
    expect((await dayLogRepo.get(TODAY))?.wakeAt).toBe('07:00');
    expect((await log({ wake: 'soon' })).kept).toEqual([]);
  });

  it('gives last night and the 7-day averages in the context', async () => {
    await dayLogRepo.update(YESTERDAY, { bedAt: '23:30', wakeAt: '06:30' });
    await dayLogRepo.update(TODAY, { bedAt: '00:30', wakeAt: '07:30', sleepHours: 7 });
    const c = (await coachPart.context!(at))!;
    expect(c).toContain('Sleep: last night 00:30 to 07:30, 7 h. Last 7 days: bed 00:00 on average (2 nights), 7 h (2 nights).');
  });
});

describe('the daily checks from stored rows', () => {
  it('reads photo, food, talk and tomorrow\'s plan', async () => {
    await db.photos.put(stamp<Photo>({ date: TODAY, angle: 'front', width: 1, height: 1, path: 'p.jpg' }));
    await mealRepo.add(TODAY, 'food-1', 'lunch');
    await noteRepo.add(TODAY, 'rant', `${TALK_NOTE_TITLE}\n\nYou: hi\n\nGame master: hello`);
    await dayLogRepo.update('2026-12-02', { plan: [{ id: 'b1', start: '09:00', end: '10:00', text: 'Gym' }] });
    expect(await setWeight(TODAY, 72.44)).toBe(true);
    expect(await setWeight(TODAY, 5)).toBe(false);
    const checks = await readChecks(TODAY, at.now, 4);
    const s = Object.fromEntries(checks.map((c) => [c.id, c.state]));
    expect(s).toMatchObject({ photo: 'done', food: 'done', talk: 'done', plan: 'done', weight: 'done', sleep: 'missed' });
    expect((await dayLogRepo.get(TODAY))?.weightKg).toBe(72.4);
  });

  it('a talk note with only Claude\'s words is not a talk', async () => {
    await noteRepo.add(TODAY, 'rant', `${TALK_NOTE_TITLE}\n\nGame master: hello`);
    expect(await stateOf(TODAY, 'talk')).toBe('open');
  });
});

describe('the context block and blunt mode', () => {
  it('names what is missed today and yesterday, short', async () => {
    await dayLogRepo.update(TODAY, { sleepHours: 7 });
    const c = (await coachPart.context!(at))!;
    expect(c.startsWith('## Daily checks\nToday, 12:00: Missed: weight, morning supplements, progress photo.')).toBe(true);
    expect(c).toContain('Done: sleep 7 h.');
    expect(c).toContain('Yesterday missed: weight, sleep');
    expect(c.split('\n')[1]!.length + c.split('\n')[2]!.length).toBeLessThanOrEqual(CHECKS_CONTEXT_CHARS);
  });

  it('switches the blunt rule with the setting, off by default', async () => {
    expect(await coachPart.context!(at)).toContain(bluntRule(false));
    await profileRepo.updateSettings({ blunt: true });
    const on = (await coachPart.context!(at))!;
    expect(on).toContain(bluntRule(true));
    expect(on).not.toContain(bluntRule(false));
  });

  it('the blunt rule: only for missed checks, once, never about him, kind when he struggles', () => {
    const on = bluntRule(true);
    expect(on).toContain('MISSED (not merely open)');
    expect(on).toContain('"bitch"');
    expect(on).toContain('once per reply');
    expect(on).toMatch(/never about his body/);
    expect(on).toMatch(/Feelings rules win and the tone is kind/);
    expect(bluntRule(false)).not.toContain('bitch');
  });

  it('gives screen time and Instagram as yesterday and a 7-day average', async () => {
    await dayLogRepo.update(YESTERDAY, { screenMin: 300 });
    await dayLogRepo.update('2026-11-29', { screenMin: 200 });
    await log({ phoneUse: { date: YESTERDAY, apps: [{ name: 'Instagram', min: 90 }] } });
    const c = (await coachPart.context!(at))!;
    expect(c).toContain('Screen time: yesterday 5 h, 7-day average 4 h 10 min (2 days).');
    expect(c).toContain('Instagram: yesterday 1 h 30 min, 7-day average 1 h 30 min (1 day).');
  });

  it('looks at eight days, today first', async () => {
    const text = await coachPart.looks!.checks!({ what: 'checks' }, at);
    expect(text.split('\n')).toHaveLength(9);
    expect(text).toContain('- Today: ');
    expect(text).toContain('- Yesterday: Missed: weight');
  });
});
