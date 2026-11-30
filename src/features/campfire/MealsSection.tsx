import { useMemo, useRef, useState } from 'react';
import { MEAL_SLOTS, foodRepo, mealRepo } from '@/data/repo';
import type { Food, MealSlot } from '@/data/types';
import { formatNutrition, portionName, sumNutrition } from '@/lib/nutrition';
import { readNumber } from './ExtrasSection';
import { Button, Chip, Section, SectionHeader, TextInput } from '@/ui/primitives';
import { TextButton } from './parts';
import type { MealView } from './queries';

const SLOT_LABEL: Record<MealSlot, string> = { breakfast: 'Breakfast', lunch: 'Lunch', dinner: 'Dinner', snack: 'Snack' };

/** The slot a new meal most likely belongs to: the first three meals of a day, then snacks. */
export function inferSlot(count: number): MealSlot {
  return MEAL_SLOTS[Math.min(count, 3)] ?? 'snack';
}

export function MealsSection({ date, meals, foods }: { date: string; meals: MealView[]; foods: Food[] }) {
  const [adding, setAdding] = useState(false);
  const { total, counted } = sumNutrition(meals.map((m) => m.meal.nutrition));
  const note = !meals.length ? 'none yet' : counted ? `${meals.length} today · ${formatNutrition(total, { grams: false }).split(' · ')[0]}` : `${meals.length} today`;
  return (
    <>
      <SectionHeader title="Meals" note={note} />
      <Section>
        <div className="flex flex-wrap gap-2" data-testid="meals">
          {meals.map(({ meal, name }) => {
            const numbers = formatNutrition(meal.nutrition).split(' · ').slice(0, 2).join(' · ');
            return (
              <button
                key={meal.id}
                type="button"
                title="Tap to remove"
                aria-label={`Remove ${name}`}
                onClick={() => void mealRepo.remove(meal.id)}
                className="raised inline-flex min-h-9 cursor-pointer items-center rounded-full border-0 bg-slate-2 px-3.5 text-left text-[14px] hover:bg-line"
              >
                {portionName(name, meal.count)}
                {numbers ? <span className="whitespace-pre text-ash"> · {numbers}</span> : null}
              </button>
            );
          })}
          {!adding ? (
            <button type="button" onClick={() => setAdding(true)} className="inline-flex min-h-9 cursor-pointer items-center rounded-full border-[1.5px] border-dashed border-line bg-transparent px-3.5 text-[14px] text-chalk hover:border-ash">
              Add a meal
            </button>
          ) : null}
        </div>
        {adding ? <MealAdder date={date} shown={meals.map((m) => m.meal.id)} foods={foods} onClose={() => setAdding(false)} /> : null}
        {meals.length ? (
          <span className="text-[13px] text-ash" data-testid="meals-total">
            {counted ? `Today: ${formatNutrition(total, { grams: false })}${counted < meals.length ? `, ${counted} of ${meals.length} meals counted` : ''}.` : ''}
            {counted < meals.length ? `${counted ? ' ' : ''}Opus fills in the rest when you paste tonight's reply.` : ''}
          </span>
        ) : null}
      </Section>
    </>
  );
}

function MealAdder({ date, shown, foods, onClose }: { date: string; shown: string[]; foods: Food[]; onClose: () => void }) {
  // The slot counts the meals already on the day. `shown` comes from a live query and lags a write, so the
  // meals this adder sent that the list does not show yet are counted too: two quick adds never share a slot.
  const sending = useRef(0);
  const sent = useRef(new Set<string>());
  const [, setWrites] = useState(0);
  const visible = new Set(shown);
  for (const id of sent.current) if (visible.has(id)) sent.current.delete(id);
  const count = shown.length + sending.current + sent.current.size;
  const [name, setName] = useState('');
  const [gramsText, setGramsText] = useState('');
  const [countText, setCountText] = useState('');
  const grams = readNumber(gramsText);
  const badGrams = grams === null;
  const pieces = readNumber(countText);
  const badCount = pieces === null || (pieces !== undefined && pieces <= 0);
  const [slot, setSlot] = useState<MealSlot>(() => inferSlot(count));
  const [chosenSlot, setChosenSlot] = useState(false);
  const effectiveSlot = chosenSlot ? slot : inferSlot(count);

  const suggestions = useMemo(() => {
    const q = name.trim().toLowerCase();
    const list = q ? foods.filter((f) => f.name.toLowerCase().includes(q)) : foods;
    return list.slice(0, 8);
  }, [foods, name]);

  async function add(foodName: string) {
    const clean = foodName.trim();
    if (!clean || badGrams || badCount) return;
    // What the boxes held when this meal was sent. The write is async: anything typed while it runs
    // belongs to the next meal, so only boxes that still hold the sent text are cleared afterwards.
    const boxes = { name, gramsText, countText };
    // Read the count now, not from this render: an earlier add may still be on its way.
    const mealSlot = chosenSlot ? slot : inferSlot(shown.length + sending.current + sent.current.size);
    sending.current += 1;
    try {
      const food = await foodRepo.ensure(clean);
      const meal = await mealRepo.addPortion(date, food, mealSlot, { grams: grams ?? undefined, count: pieces ?? undefined });
      sent.current.add(meal.id);
    } finally {
      sending.current -= 1;
      setWrites((n) => n + 1);
    }
    setName((now) => (now === boxes.name ? '' : now));
    setGramsText((now) => (now === boxes.gramsText ? '' : now));
    setCountText((now) => (now === boxes.countText ? '' : now));
    setChosenSlot(false);
  }

  return (
    <div className="flex flex-col gap-3" data-testid="meal-adder">
      <div className="flex flex-wrap items-center gap-2">
        <div className="min-w-[160px] flex-1 basis-full sm:basis-0">
          <TextInput
            className="font-serif"
            value={name}
            placeholder="What did you eat?"
            aria-label="Meal"
            autoComplete="off"
            autoFocus
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') void add(name);
              if (e.key === 'Escape') onClose();
            }}
          />
        </div>
        <span className="flex w-[84px] items-center gap-1.5">
          <TextInput
            className={`text-right ${badCount ? 'text-bad' : ''}`}
            value={countText}
            placeholder="count"
            aria-label="How many, optional"
            aria-invalid={badCount}
            inputMode="decimal"
            onChange={(e) => setCountText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') void add(name);
            }}
          />
          <span className="text-ash">×</span>
        </span>
        <span className="flex w-[100px] items-center gap-1.5">
          <TextInput
            className={`text-right ${badGrams ? 'text-bad' : ''}`}
            value={gramsText}
            placeholder="grams"
            aria-label="Grams, optional"
            aria-invalid={badGrams}
            inputMode="decimal"
            onChange={(e) => setGramsText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') void add(name);
            }}
          />
          <span className="text-ash">g</span>
        </span>
        <Button variant="outline" disabled={!name.trim() || badGrams || badCount} onClick={() => void add(name)}>
          Add
        </Button>
      </div>
      <div role="group" aria-label="Which meal" className="flex flex-wrap gap-2">
        {MEAL_SLOTS.map((s) => (
          <Chip
            key={s}
            active={effectiveSlot === s}
            onClick={() => {
              setSlot(s);
              setChosenSlot(true);
            }}
          >
            {SLOT_LABEL[s]}
          </Chip>
        ))}
      </div>
      {suggestions.length ? (
        <div className="flex flex-col gap-1.5">
          <span className="text-[13px] text-ash">{name.trim() ? 'Tap to add' : 'Eaten before'}</span>
          <div className="flex flex-wrap gap-2">
            {suggestions.map((f) => {
              const kcal = f.nutrition?.kcal;
              return (
                <Chip key={f.id} onClick={() => void add(f.name)}>
                  {f.name}
                  {typeof kcal === 'number' ? <span className="text-ash"> · {Math.round(kcal)} kcal</span> : null}
                </Chip>
              );
            })}
          </div>
        </div>
      ) : null}
      <TextButton className="self-start" onClick={onClose}>
        Done adding
      </TextButton>
    </div>
  );
}
