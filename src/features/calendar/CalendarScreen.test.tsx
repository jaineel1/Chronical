import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { ShellProvider } from '@/app/shellContext';
import { dayLogRepo, profileRepo, resetAll } from '@/data/repo';
import { todayKey } from '@/lib/dates';
import { ALERT_NOTE, CalendarScreen } from './CalendarScreen';
import { FakeCalendar } from './fakeMcp';
import { resetLoop } from './loop';
import { resetMirrorStatus } from './status';

const g = globalThis as { claude?: unknown };

function host(mcp: unknown) {
  g.claude = { use: async (name: string) => (name === 'mcp' ? mcp : null) };
}

function renderScreen() {
  return render(
    <MemoryRouter initialEntries={['/calendar']}>
      <ShellProvider>
        <Routes>
          <Route path="/calendar" element={<CalendarScreen />} />
          <Route path="/more" element={<p data-testid="more-page">More</p>} />
        </Routes>
      </ShellProvider>
    </MemoryRouter>,
  );
}

beforeEach(async () => {
  // Noon, so the 23:58 block is still to come whatever the hour the tests run at.
  const noon = new Date();
  noon.setHours(12, 0, 0, 0);
  vi.useFakeTimers({ toFake: ['Date'], now: noon });
  await resetAll();
  resetLoop();
  resetMirrorStatus();
  await profileRepo.ensure('Test');
  const today = todayKey(4);
  await dayLogRepo.ensure(today);
  await dayLogRepo.update(today, { plan: [{ id: 'b1', start: '23:58', end: '24:00', text: 'Lights out' }] });
});

afterEach(() => {
  vi.useRealTimers();
  delete g.claude;
});

describe('the calendar screen', () => {
  it('sends him to More outside the claude.ai build', async () => {
    renderScreen();
    expect(await screen.findByTestId('more-page')).toBeInTheDocument();
  });

  it('says so when this view has no connectors', async () => {
    host(null);
    renderScreen();
    expect(await screen.findByTestId('calendar-no-mcp')).toBeInTheDocument();
  });

  it('turns on with his click: lists his calendars, picks Chronicle, sends the day', async () => {
    const fake = new FakeCalendar();
    fake.calendars.push({ id: 'chron@group.calendar.google.com', summary: 'Chronicle', timeZone: 'Asia/Kolkata' });
    host(fake);
    renderScreen();
    expect(await screen.findByText(ALERT_NOTE)).toBeInTheDocument();
    expect(fake.calls).toEqual([]);
    fireEvent.click(await screen.findByRole('button', { name: 'Send my schedule to Google Calendar' }));
    expect(await screen.findByTestId('calendar-where')).toHaveTextContent('To "Chronicle".');
    await waitFor(() => expect(fake.mine()).toHaveLength(1));
    expect(fake.calls[0]!.tool).toBe('list_calendars');
    expect(fake.mine()[0]!.calendarId).toBe('chron@group.calendar.google.com');
    const cal = (await profileRepo.get())?.settings.calendar;
    expect(cal).toMatchObject({ on: true, calendarId: 'chron@group.calendar.google.com', calendarName: 'Chronicle' });
    await waitFor(() => expect(screen.getByTestId('calendar-last')).toHaveTextContent('1 new, 0 changed, 0 removed'));
  });

  it('gives the one fix a missing connector needs', async () => {
    const fake = new FakeCalendar();
    fake.failNext = [{ code: 'server_not_connected' }];
    host(fake);
    renderScreen();
    fireEvent.click(await screen.findByRole('button', { name: 'Send my schedule to Google Calendar' }));
    expect(await screen.findByTestId('calendar-problem')).toHaveTextContent('Add Google Calendar in Claude: Settings, Connectors.');
    expect((await profileRepo.get())?.settings.calendar?.on).not.toBe(true);
  });

  it('switches kinds and the alert, and turns off removing what is still to come', async () => {
    const fake = new FakeCalendar();
    host(fake);
    await profileRepo.updateSettings({ calendar: { on: true, calendarId: 'him@example.com', calendarName: 'him@example.com' } });
    renderScreen();
    fireEvent.click(await screen.findByTestId('calendar-send'));
    await waitFor(() => expect(fake.mine()).toHaveLength(1));
    fireEvent.click(screen.getByTestId('calendar-what-classes'));
    await waitFor(async () => expect((await profileRepo.get())?.settings.calendar?.what?.classes).toBe(true));
    fireEvent.change(screen.getByTestId('calendar-alert'), { target: { value: '30' } });
    await waitFor(async () => expect((await profileRepo.get())?.settings.calendar?.alertMin).toBe(30));
    fireEvent.click(screen.getByTestId('calendar-off'));
    fireEvent.click(screen.getByTestId('calendar-remove'));
    fireEvent.click(screen.getByTestId('calendar-off-confirm'));
    expect(await screen.findByTestId('calendar-note')).toHaveTextContent('1 event still to come removed');
    expect(fake.mine()).toEqual([]);
    expect((await profileRepo.get())?.settings.calendar?.on).toBe(false);
  });
});
