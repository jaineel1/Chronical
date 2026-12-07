import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import { ShellProvider } from '@/app/shellContext';
import { datedRepo } from '@/data/datedRepo';
import { db } from '@/data/db';
import { dayLogRepo, gameRepo, profileRepo, resetAll, routineLogRepo, routineRepo } from '@/data/repo';
import { VoiceSessionContext, type VoiceSession } from '@/features/console/sessionContext';
import { addDays, fromDayKey, todayKey } from '@/lib/dates';
import { ComingUp } from './ComingUp';
import { DayHeader } from './DayHeader';
import { NextUp } from './NextUp';
import { TodayCard } from './TodayCard';
import { levelXp } from './xp';

const today = todayKey();

function Where() {
  return <span data-testid="where">{useLocation().pathname}</span>;
}

function renderAt(path: string, ui: React.ReactElement, session: Partial<VoiceSession> | null = null) {
  return render(
    <ShellProvider>
      <VoiceSessionContext.Provider value={session as VoiceSession | null}>
        <MemoryRouter initialEntries={[path]}>
          <Where />
          <Routes>
            <Route path="*" element={ui} />
          </Routes>
        </MemoryRouter>
      </VoiceSessionContext.Provider>
    </ShellProvider>,
  );
}

const draft = { pillar: 'BODY' as const, subStat: 'Strength', days: [] as number[], upside: '', cost: '', streak: 0, shields: 1, archived: false, sortOrder: 0 };

beforeEach(async () => {
  await resetAll();
  await profileRepo.ensure('Jaineel');
});

describe('DayHeader', () => {
  it('today: weekday and Today, the date large, both arrows, the level in XP, the avatar to You', async () => {
    for (const s of await db.subStatState.toArray()) await gameRepo.setSubStatPoints(s.pillar, s.name, 10);
    renderAt('/now', <DayHeader />);
    expect(screen.getByTestId('day-eyebrow').textContent).toMatch(/^\w+ · Today$/);
    expect(screen.getByTestId('day-heading').textContent).toMatch(/^\d{1,2} [A-Z][a-z]+$/);
    expect(screen.getByTestId('day-prev')).toBeEnabled();
    expect(screen.getByTestId('day-next')).toBeEnabled();
    const x = levelXp(10);
    await waitFor(() => expect(screen.getByTestId('day-level-text').textContent).toBe(`Day 1 · Level ${x.level}`));
    expect(screen.getByTestId('day-xp').textContent).toBe(`${x.current} / ${x.span} XP`);
    expect(screen.getByTestId('day-avatar')).toHaveAttribute('href', '/you');
    expect(screen.getByTestId('day-avatar').textContent).toBe('J');
  });

  it('the arrows move the day in the URL: yesterday, and back to the bare path', async () => {
    renderAt('/now', <DayHeader />);
    fireEvent.click(screen.getByTestId('day-prev'));
    await waitFor(() => expect(screen.getByTestId('where').textContent).toBe(`/now/${addDays(today, -1)}`));
    expect(screen.getByTestId('day-eyebrow').textContent).toMatch(/· Yesterday$/);
    fireEvent.click(screen.getByTestId('day-next'));
    await waitFor(() => expect(screen.getByTestId('where').textContent).toBe('/now'));
  });

  it('Now stops 14 days ahead; Food stops at today', () => {
    const last = addDays(today, 14);
    const a = renderAt(`/now/${last}`, <DayHeader />);
    expect(screen.getByTestId('day-next')).toBeDisabled();
    a.unmount();
    renderAt('/food', <DayHeader />);
    expect(screen.getByTestId('day-next')).toBeDisabled();
    expect(screen.getByTestId('day-prev')).toBeEnabled();
  });

  it('a screen with no per-day view has no arrows and shows today', () => {
    renderAt('/upcoming', <DayHeader />);
    expect(screen.queryByTestId('day-prev')).toBeNull();
    expect(screen.queryByTestId('day-next')).toBeNull();
    expect(screen.getByTestId('day-eyebrow').textContent).toMatch(/· Today$/);
    expect(fromDayKey(today).getDate()).toBe(Number(screen.getByTestId('day-heading').textContent?.split(' ')[0]));
  });

  it('the "..." menu is Home\'s own, and only where Claude is on the page', async () => {
    const a = renderAt('/now', <DayHeader />);
    expect(screen.queryByTestId('more-menu')).toBeNull();
    a.unmount();
    renderAt('/now', <DayHeader />, { turns: [], freshStart: async () => ({ routines: 0, goals: 0 }) } as unknown as Partial<VoiceSession>);
    fireEvent.click(screen.getByTestId('more-menu'));
    expect(screen.getByTestId('more-panel')).toHaveTextContent('Read the morning letter');
    expect(screen.getByTestId('fresh-start')).toBeInTheDocument();
  });
});

describe('TodayCard', () => {
  it('ticks a routine, moves the ring, and shows what it earns', async () => {
    await routineRepo.create({ ...draft, name: 'Gym', weight: 10 });
    await new Promise((r) => setTimeout(r, 5)); // a later createdAt: listed second
    await routineRepo.create({ ...draft, name: 'Read', weight: 3 });
    renderAt('/now', <TodayCard date={today} />);
    expect(await screen.findByTestId('today-status')).toHaveTextContent('2 to go');
    expect(screen.getAllByTestId('routine-xp').map((e) => e.textContent)).toEqual(['+50 XP', '+15 XP']);
    expect(screen.getByTestId('today-ring')).toHaveAttribute('data-share', '0');
    fireEvent.click(screen.getByLabelText('Done: Gym'));
    await waitFor(() => expect(screen.getByTestId('today-ring')).toHaveAttribute('data-share', '0.5'));
    expect(screen.getByTestId('today-done').textContent).toBe('1/2');
    expect(screen.getByTestId('today-status')).toHaveTextContent('1 to go');
    expect((await routineLogRepo.forDate(today))[0]?.done).toBe(true);
    fireEvent.click(screen.getByLabelText('Done: Read'));
    await waitFor(() => expect(screen.getByTestId('today-status')).toHaveTextContent('All done'));
  });

  it('a day with no routines invites the next thing to say', async () => {
    renderAt('/now', <TodayCard date={today} />);
    expect(await screen.findByTestId('today-empty')).toHaveTextContent('Nothing scheduled. Tell Claude your routines.');
  });

  it('a day behind shows the routines as they ended, not tickable, with a way to edit the day', async () => {
    const y = addDays(today, -1);
    const r = await routineRepo.create({ ...draft, name: 'Gym', weight: 10, createdAt: '2020-01-01T12:00:00.000Z' } as never);
    await routineLogRepo.set(r.id, y, true);
    renderAt(`/now/${y}`, <TodayCard date={y} />);
    const box = await screen.findByLabelText('Gym, done');
    expect(box).toBeDisabled();
    expect(screen.getByTestId('edit-this-day')).toHaveAttribute('href', `/edit/day/${y}`);
  });

  it('a day ahead lists the routines scheduled, not tickable', async () => {
    const t = addDays(today, 2);
    await routineRepo.create({ ...draft, name: 'Gym', weight: 10, days: [fromDayKey(t).getDay()] });
    await routineRepo.create({ ...draft, name: 'Never that day', weight: 10, days: [(fromDayKey(t).getDay() + 1) % 7] });
    renderAt(`/now/${t}`, <TodayCard date={t} />);
    expect(await screen.findByLabelText('Gym, not done')).toBeDisabled();
    expect(screen.queryByText('Never that day')).toBeNull();
    expect(screen.getByTestId('today-status')).toHaveTextContent('1 scheduled');
    expect(screen.queryByTestId('edit-this-day')).toBeNull();
  });
});

describe('NextUp', () => {
  const at = (h: number, m = 0) => {
    const d = fromDayKey(today);
    d.setHours(h, m, 0, 0);
    return d;
  };

  it('names the next block and when, and asks Claude to plan the day', async () => {
    await dayLogRepo.update(today, { plan: [{ id: 'p1', start: '18:00', end: '19:00', text: 'Gym' }] });
    const ask = vi.fn();
    renderAt('/now', <NextUp date={today} now={at(15, 50)} />, { ask } as unknown as Partial<VoiceSession>);
    expect(await screen.findByTestId('next-title')).toHaveTextContent('Gym');
    expect(screen.getByTestId('next-when')).toHaveTextContent('Today 18:00 · in 2 h 10 m');
    expect(screen.getByTestId('next-clock')).toHaveTextContent('15:50');
    fireEvent.click(screen.getByRole('button', { name: 'Plan the day with Claude' }));
    expect(ask).toHaveBeenCalledWith('Plan my day.');
  });

  it('after 20:00 it plans tomorrow, and the next dated item leads', async () => {
    await datedRepo.add({ text: 'Exam', date: addDays(today, 1), time: '10:00' });
    const ask = vi.fn();
    renderAt('/now', <NextUp date={today} now={at(20, 30)} />, { ask } as unknown as Partial<VoiceSession>);
    expect(await screen.findByTestId('next-title')).toHaveTextContent('Exam');
    expect(screen.getByTestId('next-when')).toHaveTextContent('Tomorrow 10:00 · in 13 h 30 m');
    fireEvent.click(screen.getByRole('button', { name: 'Plan tomorrow with Claude' }));
    expect(ask).toHaveBeenCalledWith('Plan my tomorrow.');
  });

  it('nothing ahead says so, and without Claude on the page there is no button', async () => {
    renderAt('/now', <NextUp date={today} now={at(12)} />);
    expect(await screen.findByTestId('next-nothing')).toHaveTextContent('Nothing on the clock. Tell Claude your day.');
    expect(screen.queryByTestId('plan-with-claude')).toBeNull();
  });

  it('a day ahead plans that day', async () => {
    const t = addDays(today, 3);
    await dayLogRepo.update(t, { plan: [{ id: 'p1', start: '09:00', end: '10:00', text: 'Standup' }] });
    const ask = vi.fn();
    renderAt(`/now/${t}`, <NextUp date={t} now={at(12)} />, { ask } as unknown as Partial<VoiceSession>);
    expect(await screen.findByTestId('next-title')).toHaveTextContent('Standup');
    fireEvent.click(screen.getByRole('button', { name: 'Plan this day with Claude' }));
    expect(ask.mock.calls[0]?.[0]).toMatch(/^Plan \w+, \d{1,2} \w+\.$/);
  });
});

describe('ComingUp', () => {
  it('lists groups in order with pills, caps at eight, and ticking marks the item done', async () => {
    await datedRepo.add({ text: 'Exam', date: addDays(today, 1), time: '10:00' });
    await datedRepo.add({ text: 'Invoice', date: addDays(today, -2) });
    await datedRepo.add({ text: 'Raise', date: addDays(today, 63) });
    for (let i = 0; i < 9; i++) await datedRepo.add({ text: `Thing ${i}`, date: addDays(today, 30 + i) });
    renderAt('/now', <ComingUp today={today} />);
    await screen.findByTestId('coming-late');
    expect(screen.getAllByTestId('coming-row')).toHaveLength(8);
    expect(['late', 'tomorrow', 'later'].every((g) => screen.queryByTestId(`coming-${g}`))).toBe(true);
    expect(screen.queryByTestId('coming-today')).toBeNull();
    const pills = screen.getAllByTestId('coming-pill').map((p) => p.textContent);
    expect(pills.slice(0, 2)).toEqual(['2 days late', '10:00']);
    expect(screen.getByTestId('coming-see-all')).toHaveAttribute('href', '/upcoming');
    fireEvent.click(screen.getByLabelText('Done: Exam'));
    await waitFor(async () => expect((await datedRepo.list()).find((i) => i.text === 'Exam')?.doneAt).toBeTruthy());
  });

  it('with nothing dated it invites the next thing to say', async () => {
    renderAt('/now', <ComingUp today={today} />);
    expect(await screen.findByTestId('coming-empty')).toHaveTextContent('Nothing with a date yet.');
  });
});
