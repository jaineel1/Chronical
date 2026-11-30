import { beforeEach, describe, expect, it } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { ShellProvider } from '@/app/shellContext';
import { dayLogRepo, profileRepo, resetAll } from '@/data/repo';
import { DEFAULT_ROLLOVER_HOUR, todayKey } from '@/lib/dates';
import { HealthScreen } from './HealthScreen';

function renderScreen() {
  return render(
    <ShellProvider>
      <MemoryRouter initialEntries={['/health']}>
        <Routes>
          <Route path="health" element={<HealthScreen />} />
        </Routes>
      </MemoryRouter>
    </ShellProvider>,
  );
}

beforeEach(async () => {
  await resetAll();
  await profileRepo.ensure('Jai');
});

describe('HealthScreen', () => {
  it('invites the first line, files a pasted one, and says what it kept and refused', async () => {
    const today = todayKey(DEFAULT_ROLLOVER_HOUR);
    await dayLogRepo.update(today, { weightKg: 73 });
    renderScreen();
    expect(await screen.findByText(/typed by you/)).toBeTruthy();
    fireEvent.change(screen.getByTestId('health-input'), { target: { value: 'health steps=11352 weight=72.4 resting=999' } });
    fireEvent.submit(screen.getByTestId('health-paste'));
    expect((await screen.findByTestId('health-kept')).textContent).toContain('steps 11,352');
    const refused = screen.getByTestId('health-refused').textContent ?? '';
    expect(refused).toContain('kept yours');
    expect(refused).toContain('resting=999');
    await waitFor(() => expect(screen.getByTestId('health-v-steps').textContent).toBe('11,352 steps'));
    expect(screen.getByTestId('health-v-weight').textContent).toBe('Weight 73 kg (yours)');
  });

  it('says plainly when the text is not a Health line', async () => {
    renderScreen();
    expect(await screen.findByTestId('health-empty')).toBeTruthy();
    fireEvent.change(screen.getByTestId('health-input'), { target: { value: 'walked a lot' } });
    fireEvent.submit(screen.getByTestId('health-paste'));
    expect(await screen.findByTestId('health-not-line')).toBeTruthy();
  });
});
