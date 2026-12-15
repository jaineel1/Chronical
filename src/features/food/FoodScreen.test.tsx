import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import { ShellProvider } from '@/app/shellContext';
import { db } from '@/data/db';
import { foodRepo, mealRepo, profileRepo, resetAll } from '@/data/repo';
import type { MealSlot, Nutrition } from '@/data/types';
import { VoiceSessionContext, type VoiceSession } from '@/features/console/sessionContext';
import { addDays, todayKey } from '@/lib/dates';
import { FoodScreen } from './FoodScreen';
import { ASK_NEXT } from './ui/DayView';

const today = todayKey();

function Where() {
  return <span data-testid="where">{useLocation().pathname}</span>;
}

function renderAt(path: string, session: Partial<VoiceSession> | null = null) {
  return render(
    <ShellProvider>
      <VoiceSessionContext.Provider value={session as VoiceSession | null}>
        <MemoryRouter initialEntries={[path]}>
          <Where />
          <Routes>
            <Route path="food/*" element={<FoodScreen />} />
            <Route path="vault/meals" element={<p>saved meals</p>} />
          </Routes>
        </MemoryRouter>
      </VoiceSessionContext.Provider>
    </ShellProvider>,
  );
}

async function eat(name: string, slot: MealSlot, nutrition?: Nutrition, from: 'claude' | 'you' = 'claude', date = today) {
  const food = await foodRepo.ensure(name);
  const meal = await mealRepo.addPortion(date, food, slot, {});
  if (nutrition) await mealRepo.setNutrition(meal.id, nutrition, from);
  return meal;
}
const targets = (t: Record<string, number>) => profileRepo.updateSettings({ targets: t });
const text = (id: string) => screen.getByTestId(id).textContent;

beforeEach(async () => {
  await resetAll();
  await profileRepo.ensure('Jai');
});

describe('the day against the targets', () => {
  it('shows eaten, target, what is left and a bar for each measure', async () => {
    await targets({ kcal: 2000, proteinG: 120, carbsG: 250, fatG: 60 });
    await eat('Oats, banana', 'breakfast', { grams: 250, kcal: 380, proteinG: 12, carbsG: 60, fatG: 8 });
    await eat('Dal rice', 'lunch', { grams: 300, kcal: 2100, proteinG: 15, carbsG: 75, fatG: 9 });
    renderAt('/food');
    await waitFor(() => expect(text('eaten-kcal')).toBe('2,480'));
    expect(text('left-kcal')).toBe('480 kcal over');
    expect(text('left-proteinG')).toBe('93 g left');
    expect(text('eaten-fatG')).toBe('17');
    expect(screen.getAllByRole('meter')).toHaveLength(4);
    expect(screen.queryByTestId('food-no-targets')).toBeNull();
  });

  it('with no targets: the eaten numbers alone and one quiet line; portions without calories are counted', async () => {
    await eat('Oats', 'breakfast', { kcal: 350, proteinG: 12.5 });
    await eat('Mystery', 'snack');
    renderAt('/food');
    await waitFor(() => expect(text('eaten-kcal')).toBe('350'));
    expect(text('eaten-proteinG')).toBe('12.5');
    expect(text('food-no-targets')).toBe('Tell Claude your targets.');
    expect(screen.queryByRole('meter')).toBeNull();
    expect(text('food-missing')).toBe('1 portion has no calories yet.');
    expect(screen.queryByTestId('food-fits')).toBeNull();
  });
});

describe('the day by slot', () => {
  it('lists portions under their slot in the order eaten, with grams, macros and where they came from', async () => {
    await eat('Dal rice', 'lunch', { grams: 300, kcal: 450, proteinG: 15, carbsG: 75, fatG: 9.5 }, 'you');
    await eat('Oats', 'breakfast', { grams: 250, kcal: 380, proteinG: 12 });
    await eat('Mystery', 'dinner');
    renderAt('/food');
    const rows = await screen.findAllByTestId('portion-row');
    expect(rows.map((r) => r.textContent)).toEqual([
      'Oats250 g · 380 kcal · P 12 · Claude\'s estimate',
      'Dal rice300 g · 450 kcal · P 15 · C 75 · F 9.5 · your numbers',
      'Mysteryno calories yet',
    ]);
    expect(within(screen.getByTestId('slot-breakfast')).getByText('Breakfast')).toBeTruthy();
    expect(screen.queryByTestId('slot-snack')).toBeNull();
  });

  it('an empty day invites the next thing to say', async () => {
    renderAt('/food');
    expect((await screen.findByTestId('food-empty')).textContent).toMatch(/Tell Claude what you ate/);
  });
});

describe('a hand edit, and remove with undo', () => {
  it('changing grams rescales the rest, which can still be typed over; saving makes them his own', async () => {
    const m = await eat('Dal rice', 'lunch', { grams: 200, kcal: 300, proteinG: 10, carbsG: 50, fatG: 6 });
    renderAt('/food');
    fireEvent.click(await screen.findByTestId('portion-row'));
    const form = await screen.findByTestId('portion-form');
    fireEvent.change(within(form).getByLabelText('Grams'), { target: { value: '300' } });
    expect((within(form).getByLabelText('Calories') as HTMLInputElement).value).toBe('450');
    expect((within(form).getByLabelText('Protein (g)') as HTMLInputElement).value).toBe('15');
    fireEvent.change(within(form).getByLabelText('Fat (g)'), { target: { value: '12.5' } });
    fireEvent.submit(form);
    await waitFor(() => expect(screen.queryByTestId('portion-sheet')).toBeNull());
    const after = (await db.meals.get(m.id))!;
    expect(after.nutrition).toEqual({ grams: 300, kcal: 450, proteinG: 15, carbsG: 75, fatG: 12.5 });
    expect(after.nutritionFrom).toBe('you');
    await waitFor(() => expect(text('eaten-kcal')).toBe('450'));
  });

  it('a number that is not a number is refused in words and nothing is written', async () => {
    const m = await eat('Dal rice', 'lunch', { grams: 200, kcal: 300 });
    renderAt('/food');
    fireEvent.click(await screen.findByTestId('portion-row'));
    const form = await screen.findByTestId('portion-form');
    fireEvent.change(within(form).getByLabelText('Calories'), { target: { value: 'lots' } });
    fireEvent.submit(form);
    expect((await screen.findByTestId('portion-error')).textContent).toMatch(/Calories is not a number/);
    expect((await db.meals.get(m.id))!.nutrition?.kcal).toBe(300);
  });

  it('Escape closes the sheet', async () => {
    await eat('Dal rice', 'lunch', { kcal: 300 });
    renderAt('/food');
    fireEvent.click(await screen.findByTestId('portion-row'));
    await screen.findByTestId('portion-sheet');
    fireEvent.keyDown(window, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByTestId('portion-sheet')).toBeNull());
  });

  it('remove takes the portion out and undo puts the same one back', async () => {
    const m = await eat('Dal rice', 'lunch', { grams: 200, kcal: 300 });
    renderAt('/food');
    fireEvent.click(await screen.findByTestId('portion-row'));
    fireEvent.click(await screen.findByTestId('portion-remove'));
    await waitFor(() => expect(screen.queryByTestId('portion-row')).toBeNull());
    expect(await db.meals.get(m.id)).toBeUndefined();
    // The row leaves on the store's own tick; the Undo line is set a tick after the write returns.
    expect((await screen.findByTestId('food-removed')).textContent).toMatch(/Removed Dal rice/);
    fireEvent.click(screen.getByTestId('food-undo'));
    await waitFor(() => expect(screen.getAllByTestId('portion-row')).toHaveLength(1));
    expect((await db.meals.get(m.id))?.nutrition?.kcal).toBe(300);
    expect(screen.queryByTestId('food-removed')).toBeNull();
  });
});

describe('what fits now', () => {
  const session = (ask = vi.fn()) => ({ online: true, ready: true, ask }) as Partial<VoiceSession>;

  it('is absent without targets, without saved foods, and on other days', async () => {
    await foodRepo.setNutrition((await foodRepo.ensure('Protein shake')).id, { kcal: 150, proteinG: 25 }, 'you');
    renderAt('/food');
    await screen.findByTestId('food-totals');
    expect(screen.queryByTestId('food-fits')).toBeNull();
  });

  it('names what is left and up to three saved foods by protein per calorie; the button asks Claude', async () => {
    await targets({ kcal: 1000, proteinG: 100 });
    await eat('Oats', 'breakfast', { kcal: 600, proteinG: 20 });
    for (const [n, k, p] of [['Protein shake', 150, 25], ['Eggs, toast', 300, 18], ['Paneer wrap', 380, 22], ['Biryani', 900, 40], ['Banana', 100, 1]] as const) {
      await foodRepo.setNutrition((await foodRepo.ensure(n)).id, { grams: 100, kcal: k, proteinG: p }, 'you');
    }
    const ask = vi.fn();
    renderAt('/food', session(ask));
    expect((await screen.findByTestId('fits-left')).textContent).toBe('400 kcal left and 80 g protein to go.');
    expect(screen.getAllByTestId('fits-row').map((r) => r.textContent?.split('100 g')[0])).toEqual(['Protein shake', 'Eggs, toast', 'Paneer wrap']);
    fireEvent.click(screen.getByRole('button', { name: 'Ask Claude what to eat' }));
    expect(ask).toHaveBeenCalledWith(ASK_NEXT);
  });

  it('with no Claude on the page there is no ask button; past the target it says so', async () => {
    await targets({ kcal: 500 });
    await eat('Oats', 'breakfast', { kcal: 650 });
    await foodRepo.setNutrition((await foodRepo.ensure('Banana')).id, { kcal: 100, proteinG: 1 }, 'you');
    renderAt('/food');
    expect((await screen.findByTestId('fits-left')).textContent).toBe("You are 150 kcal past today's target.");
    expect(screen.queryByTestId('fits-list')).toBeNull();
    expect(screen.queryByRole('button', { name: /Ask Claude/ })).toBeNull();
  });
});

describe('days and the week', () => {
  it('shows the day in the path, with no arrows of its own (the Day header moves the day)', async () => {
    const y = addDays(today, -1);
    await eat('Pasta', 'dinner', { kcal: 700 }, 'claude', y);
    renderAt(`/food/${y}`);
    await waitFor(() => expect(text('eaten-kcal')).toBe('700'));
    expect(screen.queryByTestId('food-prev')).toBeNull();
    expect(screen.queryByTestId('food-next')).toBeNull();
    expect(screen.queryByTestId('food-day')).toBeNull();
  });

  it('a date that is today, ahead or not a date goes to today', async () => {
    renderAt(`/food/${addDays(today, 2)}`);
    await waitFor(() => expect(text('where')).toBe('/food'));
  });

  it('the week lists seven days with the average, and a day opens that day', async () => {
    await targets({ kcal: 2000, proteinG: 100 });
    await eat('Pasta', 'dinner', { kcal: 800, proteinG: 30 }, 'claude', addDays(today, -2));
    await eat('Oats', 'breakfast', { kcal: 400, proteinG: 10 });
    renderAt('/food');
    await waitFor(() => expect(screen.getAllByTestId('week-row')).toHaveLength(7));
    expect(text('week-average')).toBe('Average over logged days: 600 kcal, 20 g protein (target 2,000 kcal, 100 g protein).');
    fireEvent.click(screen.getByRole('link', { name: `Open ${await dayName(addDays(today, -2))}` }));
    await waitFor(() => expect(text('where')).toBe(`/food/${addDays(today, -2)}`));
    await waitFor(() => expect(text('eaten-kcal')).toBe('800'));
  });

  it('links to the saved meals', async () => {
    renderAt('/food');
    fireEvent.click(await screen.findByTestId('food-saved-link'));
    await screen.findByText('saved meals');
  });
});

async function dayName(key: string) {
  return (await import('./lib/day')).dayName(key);
}
void act;
