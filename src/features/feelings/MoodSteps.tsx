import { MOOD_WORDS } from './lib';

/**
 * The five steps, Very low to Very good, as a row of buttons. On the screen a step is chosen (and can
 * be chosen again to clear it); on the home tile a press keeps the check-in at once.
 */
export function MoodSteps({ value, onPick, size = 'md', label }: { value?: number; onPick(mood: number): void; size?: 'sm' | 'md'; label: string }) {
  const text = size === 'sm' ? 'text-[13px]' : 'text-[14px]';
  return (
    <div role="group" aria-label={label} className="grid grid-cols-5 gap-1.5" data-testid="mood-steps">
      {MOOD_WORDS.map((word, i) => {
        const mood = i + 1;
        const on = value === mood;
        return (
          <button
            key={word}
            type="button"
            onClick={() => onPick(mood)}
            aria-pressed={value === undefined ? undefined : on}
            className={`flex min-h-11 cursor-pointer items-center justify-center rounded-inner border-0 px-1 py-2 text-center leading-tight ${text} ${on ? 'bg-chalk text-bone-ink' : 'bg-slate-2 text-chalk hover:bg-line'}`}
            data-testid={`mood-${mood}`}
          >
            {word}
          </button>
        );
      })}
    </div>
  );
}
