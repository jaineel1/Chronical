import { useState, type FormEvent } from 'react';
import { mealRepo } from '@/data/repo';
import type { Nutrition } from '@/data/types';
import { Sheet } from '@/features/console/ui/Sheet';
import { scaleNutrition } from '@/lib/nutrition';
import { Button, Field, TextInput } from '@/ui/primitives';
import { readNumber } from '../lib/day';
import type { Portion } from '../queries';

const text = (n: number | undefined, whole = false) => (n === undefined ? '' : String(whole ? Math.round(n) : Math.round(n * 10) / 10));

/**
 * One portion, open for a hand edit. Changing the grams rescales the other numbers from the saved
 * ones (as `scaleNutrition` does) and they can still be typed over; saving writes them as his own, so
 * a later estimate never overwrites them.
 */
export function PortionSheet({ portion, onClose, onRemove }: { portion: Portion; onClose(): void; onRemove(portion: Portion): void }) {
  const { meal, name } = portion;
  const n = meal.nutrition;
  const [grams, setGrams] = useState(text(n?.grams));
  const [kcal, setKcal] = useState(text(n?.kcal, true));
  const [protein, setProtein] = useState(text(n?.proteinG));
  const [carbs, setCarbs] = useState(text(n?.carbsG));
  const [fat, setFat] = useState(text(n?.fatG));
  const [count, setCount] = useState(text(meal.count));
  const [error, setError] = useState('');

  const onGrams = (v: string) => {
    setGrams(v);
    const g = readNumber(v);
    if (typeof g === 'number' && g > 0 && n?.grams) {
      const s = scaleNutrition(n, g);
      setKcal(text(s.kcal, true));
      setProtein(text(s.proteinG));
      setCarbs(text(s.carbsG));
      setFat(text(s.fatG));
    }
  };

  const save = async (e: FormEvent) => {
    e.preventDefault();
    const fields: [string, string, number][] = [
      ['Grams', grams, 5000],
      ['Calories', kcal, 6000],
      ['Protein', protein, 500],
      ['Carbs', carbs, 1000],
      ['Fat', fat, 500],
      ['Pieces', count, 100],
    ];
    const read = fields.map(([label, v, max]) => ({ label, v: readNumber(v, max) }));
    const bad = read.find((r) => r.v === null);
    if (bad) {
      setError(`${bad.label} is not a number. Use digits, like 250 or 12.5.`);
      return;
    }
    const [g, k, p, c, f, pieces] = read.map((r) => r.v as number | undefined);
    const next: Nutrition = {};
    if (g !== undefined) next.grams = g;
    if (k !== undefined) next.kcal = Math.round(k);
    if (p !== undefined) next.proteinG = p;
    if (c !== undefined) next.carbsG = c;
    if (f !== undefined) next.fatG = f;
    await mealRepo.setNutrition(meal.id, Object.keys(next).length ? next : undefined, 'you');
    if (pieces !== meal.count) await mealRepo.setCount(meal.id, pieces);
    onClose();
  };

  return (
    <Sheet title={name} note={meal.nutritionFrom === 'you' ? 'Your numbers' : meal.nutritionFrom === 'claude' ? "Claude's estimate" : undefined} onClose={onClose} testId="portion-sheet">
      <form onSubmit={(e) => void save(e)} className="flex flex-col gap-3" data-testid="portion-form">
        <p className="m-0 max-w-[60ch] text-[13px] text-ash">Change the grams and the rest follow. Type over any number to set it yourself.</p>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Grams">
            <TextInput inputMode="decimal" value={grams} onChange={(e) => onGrams(e.target.value)} />
          </Field>
          <Field label="Pieces">
            <TextInput inputMode="decimal" value={count} onChange={(e) => setCount(e.target.value)} />
          </Field>
          <Field label="Calories">
            <TextInput inputMode="decimal" value={kcal} onChange={(e) => setKcal(e.target.value)} />
          </Field>
          <Field label="Protein (g)">
            <TextInput inputMode="decimal" value={protein} onChange={(e) => setProtein(e.target.value)} />
          </Field>
          <Field label="Carbs (g)">
            <TextInput inputMode="decimal" value={carbs} onChange={(e) => setCarbs(e.target.value)} />
          </Field>
          <Field label="Fat (g)">
            <TextInput inputMode="decimal" value={fat} onChange={(e) => setFat(e.target.value)} />
          </Field>
        </div>
        {error ? (
          <p role="alert" className="m-0 text-bad" data-testid="portion-error">
            {error}
          </p>
        ) : null}
        <div className="flex flex-wrap items-center gap-3">
          <Button type="submit" data-testid="portion-save">
            Save
          </Button>
          <Button type="button" variant="outline" onClick={() => onRemove(portion)} data-testid="portion-remove">
            Remove
          </Button>
        </div>
      </form>
    </Sheet>
  );
}
