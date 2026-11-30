import { beforeEach, describe, expect, it } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { foodRepo, mealRepo, profileRepo, resetAll } from '@/data/repo';
import { VoiceSessionContext, type VoiceSession } from '@/features/console/sessionContext';
import { todayKey } from '@/lib/dates';
import { FoodTile } from './FoodTile';

const today = todayKey();
const online = { online: true, ready: true } as VoiceSession;

const renderTile = (session: VoiceSession | null = null) =>
  render(
    <VoiceSessionContext.Provider value={session}>
      <MemoryRouter>
        <FoodTile date={today} className="col-span-2" />
      </MemoryRouter>
    </VoiceSessionContext.Provider>,
  );

async function eat(kcal?: number, proteinG?: number) {
  const meal = await mealRepo.addPortion(today, await foodRepo.ensure(`Meal ${Math.random()}`), 'lunch', {});
  if (kcal !== undefined) await mealRepo.setNutrition(meal.id, { kcal, proteinG }, 'claude');
}

beforeEach(async () => {
  await resetAll();
  await profileRepo.ensure('Jai');
});

describe('FoodTile', () => {
  it('renders nothing when nothing is logged and Claude is not on the page', async () => {
    const { container } = renderTile();
    await new Promise((r) => setTimeout(r, 50));
    expect(container.innerHTML).toBe('');
  });

  it('invites the first line when nothing is logged and Claude is on the page', async () => {
    renderTile(online);
    expect((await screen.findByTestId('tile-food-invite')).textContent).toBe('Tell Claude what you ate.');
    expect(screen.getByRole('link', { name: 'Open Food' }).getAttribute('href')).toBe('/food');
  });

  it('shows calories and protein against the targets, and the portions logged', async () => {
    await profileRepo.updateSettings({ targets: { kcal: 2000, proteinG: 100 } });
    await eat(600, 30);
    await eat(450, 20);
    renderTile();
    await waitFor(() => expect(screen.getByTestId('tile-food-kcal').textContent).toBe('Calories1,050 of 2,000 kcal'));
    expect(screen.getByTestId('tile-food-proteinG').textContent).toBe('Protein50 of 100 g');
    expect(screen.getAllByRole('meter')).toHaveLength(2);
    expect(screen.getByText('2 portions')).toBeTruthy();
  });

  it('with no targets it shows the eaten numbers alone', async () => {
    await eat(600, 30);
    renderTile();
    await waitFor(() => expect(screen.getByTestId('tile-food-kcal').textContent).toBe('Calories600 kcal'));
    expect(screen.queryByRole('meter')).toBeNull();
  });
});
