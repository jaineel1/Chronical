import { beforeEach, describe, expect, it } from 'vitest';
import { resetAll } from './repo';
import { studyRepo } from './studyRepo';

beforeEach(async () => {
  await resetAll();
});

describe('studyRepo', () => {
  it('adds subjects and lists them nearest exam first, archived apart', async () => {
    const a = await studyRepo.addSubject({ name: '  Economics ' });
    const b = await studyRepo.addSubject({ name: 'Operating systems', examDate: '2026-12-12', examTime: '09:30' });
    const c = await studyRepo.addSubject({ name: 'Discrete maths', code: 'MA201', examDate: '2026-12-06' });
    expect((await studyRepo.list()).map((s) => s.subject.id)).toEqual([c.id, b.id, a.id]);
    await studyRepo.archiveSubject(a.id);
    expect((await studyRepo.list()).map((s) => s.subject.name)).toEqual(['Discrete maths', 'Operating systems']);
    expect((await studyRepo.list({ archived: true })).map((s) => s.subject.name)).toEqual(['Economics']);
    await studyRepo.archiveSubject(a.id, false);
    expect((await studyRepo.list()).length).toBe(3);
    expect((await studyRepo.nextExams('2026-12-07')).map((s) => s.subject.name)).toEqual(['Operating systems']);
  });

  it('refuses a bad name, date or time', async () => {
    await expect(studyRepo.addSubject({ name: ' ' })).rejects.toThrow(/name/);
    await expect(studyRepo.addSubject({ name: 'X', examDate: '12 Dec' })).rejects.toThrow(/date/);
    await expect(studyRepo.addSubject({ name: 'X', examDate: '2026-12-12', examTime: '25:00' })).rejects.toThrow(/time/);
  });

  it('updates and clears fields; no exam date means no time', async () => {
    const s = await studyRepo.addSubject({ name: 'OS', examDate: '2026-12-12', examTime: '09:30' });
    const u = await studyRepo.updateSubject(s.id, { code: 'CS301', examDate: null });
    expect(u).toMatchObject({ code: 'CS301' });
    expect(u?.examDate).toBeUndefined();
    expect(u?.examTime).toBeUndefined();
    expect(await studyRepo.updateSubject('nope', { name: 'x' })).toBeUndefined();
  });

  it('adds only the topics a subject lacks, and moves levels and minutes', async () => {
    const s = await studyRepo.addSubject({ name: 'OS' });
    const first = await studyRepo.addTopics(s.id, ['Paging', 'Scheduling', 'paging', '']);
    expect(first.map((t) => t.name)).toEqual(['Paging', 'Scheduling']);
    const again = await studyRepo.addTopics(s.id, ['PAGING', 'File systems']);
    expect(again.map((t) => t.name)).toEqual(['File systems']);
    const topics = await studyRepo.topicsOf(s.id);
    expect(topics.map((t) => t.name)).toEqual(['Paging', 'Scheduling', 'File systems']);
    const p = topics[0]!;
    expect((await studyRepo.setLevel(p.id, 7, '2026-11-30'))?.level).toBe(3);
    await studyRepo.addMinutes(p.id, 40, '2026-11-30');
    expect(await studyRepo.addMinutes(p.id, 25, '2026-11-30')).toMatchObject({ minutes: 65, lastOn: '2026-11-30' });
    await expect(studyRepo.addMinutes(p.id, 0, '2026-11-30')).rejects.toThrow(/Minutes/);
    expect((await studyRepo.renameTopic(p.id, 'Paging and TLB'))?.name).toBe('Paging and TLB');
    await studyRepo.removeTopic(p.id);
    expect((await studyRepo.topicsOf(s.id)).length).toBe(2);
    expect(await studyRepo.addSubjectMinutes(s.id, 30, '2026-11-30')).toMatchObject({ minutes: 30 });
  });
});
