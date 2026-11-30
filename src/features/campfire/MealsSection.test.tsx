import { beforeEach, describe, expect, it } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '@/data/db';
import { foodRepo, resetAll } from '@/data/repo';
import { MealsSection, inferSlot } from './MealsSection';
import { useMeals } from './queries';

const DATE = '2026-11-20';

function Harness() {
  const meals = useMeals(DATE);
  const foods = useLiveQuery(() => db.foods.toArray(), []);
  if (!meals || !foods) return null;
  return <MealsSection date={DATE} meals={meals} foods={foods} />;
}

describe('MealsSection', () => {
  beforeEach(async () => {
    await resetAll();
    await foodRepo.ensure('Eggs');
    await foodRepo.ensure('Toast');
  });

  it('infers breakfast, lunch, dinner, then snacks', () => {
    expect([0, 1, 2, 3, 7].map(inferSlot)).toEqual(['breakfast', 'lunch', 'dinner', 'snack', 'snack']);
  });

  it('gives two quick meals different slots, even before the first one is saved', async () => {
    render(<Harness />);
    fireEvent.click(await screen.findByRole('button', { name: 'Add a meal' }));
    const eggs = await screen.findByRole('button', { name: /^Eggs/ });
    const toast = screen.getByRole('button', { name: /^Toast/ });
    // Both taps land before the first write is back from the store.
    act(() => {
      fireEvent.click(eggs);
      fireEvent.click(toast);
    });
    await waitFor(async () => expect(await db.meals.count()).toBe(2));
    const meals = await db.meals.toArray();
    const foods = new Map((await db.foods.toArray()).map((f) => [f.id, f.name]));
    const slots = Object.fromEntries(meals.map((m) => [foods.get(m.foodId), m.slot]));
    expect(slots).toEqual({ Eggs: 'breakfast', Toast: 'lunch' });
    // The chips follow: the next meal would be dinner.
    await waitFor(() => expect(screen.getByRole('button', { name: 'Dinner' })).toHaveAttribute('aria-pressed', 'true'));
  });
});
