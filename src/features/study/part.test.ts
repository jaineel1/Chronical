import { beforeEach, describe, expect, it } from 'vitest';
import { datedRepo } from '@/data/datedRepo';
import { profileRepo, resetAll } from '@/data/repo';
import { studyRepo } from '@/data/studyRepo';
import type { PartRun, PartTool } from '@/features/console/partTypes';
import type { Raw } from '@/features/console/raw';
import { CONTEXT_MAX, STUDY_RULES, STUDY_SPACE_RULES, studyContext, studyNote, studyPart } from './part';

const today = '2026-11-30';
const noon = new Date(`${today}T12:00:00`);

function runner(tool: PartTool) {
  const kept: string[] = [];
  const problems: string[] = [];
  const run: PartRun = { date: today, now: noon, keep: (t) => kept.push(t), problem: (t) => problems.push(t) };
  return { kept, problems, go: (input: Raw) => studyPart.run![tool]!(input, run) };
}
const look = (input: Raw) => studyPart.looks!.study!(input, { date: today });

beforeEach(async () => {
  await resetAll();
  await profileRepo.ensure('Jai');
});

describe('budgets', () => {
  it('keeps its schema, rules, notes and space inside the round budget', () => {
    const bytes = Object.values(studyPart.fields!).reduce((a, f) => a + JSON.stringify(f).length - 2, 0);
    expect(bytes).toBeLessThanOrEqual(350);
    expect(STUDY_RULES.length).toBeLessThanOrEqual(500);
    expect(studyPart.toolNotes!.length).toBeLessThanOrEqual(400);
    expect(STUDY_SPACE_RULES.length).toBeLessThanOrEqual(700);
  });
});

describe('plan subjects', () => {
  it('does nothing without its field', async () => {
    const r = runner('plan');
    await r.go({ date: 'today', blocks: [] });
    expect([r.kept, r.problems]).toEqual([[], []]);
    expect(await studyRepo.list()).toEqual([]);
  });

  it('creates a subject with its exam and topics, then updates it by name and adds only new topics', async () => {
    const r = runner('plan');
    await r.go({ subjects: [{ name: 'Operating systems', code: 'CS301', examDate: '2026-12-12', examTime: '9:30', topics: ['Paging', 'Scheduling'] }] });
    expect(r.problems).toEqual([]);
    expect(r.kept).toEqual(['New subject: Operating systems, exam Sat 12 Dec 09:30 (not in Coming up yet), CS301, 2 new topics']);
    await datedRepo.add({ text: 'OS mid-sem: Operating systems', date: '2026-12-14', kind: 'exam' });
    const r2 = runner('plan');
    await r2.go({ subjects: [{ name: 'operating systems', examDate: '2026-12-14', topics: ['paging', 'File systems'] }] });
    expect(r2.kept).toEqual(['Operating systems, exam Mon 14 Dec 09:30 (Coming up has it), 1 new topic']);
    const [s] = await studyRepo.list();
    expect(s?.subject).toMatchObject({ name: 'Operating systems', code: 'CS301', examDate: '2026-12-14', examTime: '09:30' });
    expect(s?.topics.map((t) => t.name)).toEqual(['Paging', 'Scheduling', 'File systems']);
  });

  it('clears an exam date with none, and says what was wrong with a bad date or time', async () => {
    const r = runner('plan');
    await r.go({ subjects: [{ name: 'Maths', examDate: '12 Dec', examTime: '25:00' }, { code: 'X' }, 'junk'] });
    expect(r.problems).toHaveLength(3);
    expect((await studyRepo.list())[0]?.subject.examDate).toBeUndefined();
    await studyRepo.updateSubject((await studyRepo.list())[0]!.subject.id, { examDate: '2026-12-06' });
    const r2 = runner('plan');
    await r2.go({ subjects: [{ name: 'Maths', examDate: 'none' }] });
    expect(r2.kept).toEqual(['Maths, no exam date']);
    expect((await studyRepo.list())[0]?.subject.examDate).toBeUndefined();
  });

  it('asks instead of guessing between two subjects', async () => {
    await studyRepo.addSubject({ name: 'Maths one' });
    await studyRepo.addSubject({ name: 'Maths two' });
    const r = runner('plan');
    await r.go({ subjects: [{ name: 'maths', topics: ['Sets'] }] });
    expect(r.kept).toEqual([]);
    expect(r.problems[0]).toMatch(/Maths one or Maths two/);
  });

  it('refuses a field that is not a list', async () => {
    const r = runner('plan');
    await r.go({ subjects: 'OS' });
    expect(r.problems).toHaveLength(1);
  });
});

describe('log study', () => {
  beforeEach(async () => {
    const s = await studyRepo.addSubject({ name: 'Operating systems', examDate: '2026-12-06' });
    await studyRepo.addTopics(s.id, ['Paging', 'Page replacement', 'Scheduling']);
  });

  it('adds minutes to a topic and moves the level only when given', async () => {
    const r = runner('log');
    await r.go({ study: [{ subject: 'OS', topic: 'scheduling', minutes: 40 }, { subject: 'operating systems', topic: 'Scheduling', minutes: '20', level: 'revised' }] });
    expect(r.problems).toEqual([]);
    expect(r.kept).toEqual(['Operating systems, Scheduling: 40 min', 'Operating systems, Scheduling: 20 min, revised']);
    const t = (await studyRepo.list())[0]!.topics.find((x) => x.name === 'Scheduling');
    expect(t).toMatchObject({ minutes: 60, level: 2, lastOn: today });
  });

  it('keeps minutes on the subject when no topic is named, and a topic he names that is new', async () => {
    const r = runner('log');
    await r.go({ study: [{ subject: 'Operating systems', minutes: 30 }, { subject: 'Operating systems', topic: 'Deadlocks', minutes: 25 }] });
    expect(r.kept).toEqual(['Operating systems: 30 min', 'Operating systems, new topic Deadlocks: 25 min']);
    const s = (await studyRepo.list())[0]!;
    expect(s.subject.minutes).toBe(30);
    expect(s.topics.map((t) => t.name)).toContain('Deadlocks');
  });

  it('reports a missing subject, an ambiguous topic, bad numbers and an entry with nothing to log', async () => {
    const r = runner('log');
    await r.go({
      study: [
        { subject: 'Chemistry', minutes: 30 },
        { subject: 'Operating systems', topic: 'scheduling paging', minutes: 10 },
        { subject: 'Operating systems', topic: 'Paging', minutes: 5000, level: 9 },
        { subject: 'Operating systems', topic: 'Paging' },
        { subject: 'Operating systems', level: 2 },
      ],
    });
    expect(r.kept).toEqual([]);
    expect(r.problems).toHaveLength(6);
    expect(r.problems[0]).toMatch(/No subject called "Chemistry"/);
    expect(r.problems[1]).toMatch(/Paging or Scheduling/);
    expect((await studyRepo.list())[0]!.topics.every((t) => !t.minutes && t.level === 0)).toBe(true);
  });
});

describe('look, context and note', () => {
  beforeEach(async () => {
    const s = await studyRepo.addSubject({ name: 'Discrete maths', code: 'MA201', examDate: '2026-12-06', examTime: '08:00' });
    const [a, b, c] = await studyRepo.addTopics(s.id, ['Logic', 'Sets', 'Graphs', 'Trees']);
    await studyRepo.setLevel(a!.id, 3, '2026-11-28');
    await studyRepo.setLevel(b!.id, 1, '2026-11-20');
    await studyRepo.setLevel(c!.id, 1, '2026-11-29');
    await studyRepo.addSubject({ name: 'Economics' });
    await studyRepo.addSubject({ name: 'Far away', examDate: '2027-02-01' });
  });

  it('lists every subject, or one by name', async () => {
    const all = await look({ what: 'study' });
    expect(all).toContain('Discrete maths (MA201): exam Sun 6 Dec 08:00, in 6 days, ready 42%');
    expect(all).toContain('least ready: Trees, Sets, Graphs');
    expect(all).toContain('Economics: no exam date, ready unknown (no topics)');
    const one = await look({ what: 'study', name: 'discrete' });
    expect(one).toContain('- Sets: 1 read once, 0 min, last Fri 20 Nov');
    await expect(look({ what: 'study', name: 'Chemistry' })).rejects.toThrow(/No subject called/);
  });

  it('gives exams of the next 21 days and the least ready topics of the nearest', async () => {
    const text = (await studyContext({ date: today, now: noon }))!;
    expect(text.startsWith('## Exams ahead')).toBe(true);
    expect(text).toContain('- Discrete maths: Sun 6 Dec 08:00, in 6 days, ready 42%');
    expect(text).not.toContain('Far away');
    expect(text).toContain('Least ready for Discrete maths: Trees (not started, never touched); Sets (read once, last 10d ago); Graphs (read once, last 1d ago).');
    expect(text.length).toBeLessThanOrEqual(CONTEXT_MAX);
  });

  it('says nothing when no exam is near', async () => {
    expect(await studyContext({ date: '2026-12-10', now: noon })).toBeUndefined();
  });

  it('notes what is open on the screen', async () => {
    expect(await studyNote('/study', { date: today })).toMatch(/nearest exam Discrete maths/);
    const id = (await studyRepo.list())[0]!.subject.id;
    expect(await studyNote(`/study/${id}`, { date: today })).toMatch(/^He has Discrete maths \(MA201\)/);
    expect(await studyNote('/study/nope', { date: today })).toBeUndefined();
  });
});
