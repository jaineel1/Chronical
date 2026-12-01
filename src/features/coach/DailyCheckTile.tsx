import { useState } from 'react';
import { Link } from 'react-router';
import { TileTitle } from '@/features/console/bits';
import { Tile } from '@/features/console/ui/Tile';
import { useNow } from '@/features/campfire/parts';
import { isHosted } from '@/lib/claude/host';
import { stateWords, type Check } from './checks';
import { useDailyChecks } from './queries';
import { WEIGHT_MAX, WEIGHT_MIN, setSupplement, setWeight } from './read';

/** The line "Tell Claude" sends: he pressed it, so this is his call to spend. */
export const TELL_CLAUDE_LINE = 'Daily check: ask me for what is still open today, one at a time.';

function State({ c }: { c: Check }) {
  const tone = c.state === 'missed' ? 'text-bad' : c.state === 'done' ? 'text-good' : 'text-ash';
  return (
    <span className={`shrink-0 text-right text-[13px] ${tone}`} data-testid={`check-state-${c.id}`}>
      {stateWords(c)}
    </span>
  );
}

/**
 * Home: the things he asked to be held to every day, each done, open or missed in words. Supplements
 * tick here, weight takes a number here, the photo opens Progress; the rest are said to Claude. No model
 * call unless he presses Tell Claude.
 */
export function DailyCheckTile({ date, onTalk, className = '' }: { date: string; onTalk?: (line: string) => void; className?: string }) {
  const now = useNow(30_000);
  const checks = useDailyChecks(date, now);
  const [weighing, setWeighing] = useState(false);
  const [kg, setKg] = useState('');
  const [said, setSaid] = useState('');
  if (!checks) return null;
  const done = checks.filter((c) => c.state === 'done').length;
  const left = checks.some((c) => c.state !== 'done');

  async function saveWeight() {
    const n = Number(kg.replace(',', '.'));
    if (!(await setWeight(date, n))) {
      setSaid(`Weight is a number of kg from ${WEIGHT_MIN} to ${WEIGHT_MAX}.`);
      return;
    }
    setKg('');
    setSaid('');
    setWeighing(false);
  }

  const row = (c: Check) => {
    const name = <span className={`min-w-0 flex-1 ${c.state === 'done' ? 'text-ash' : ''}`}>{c.label}</span>;
    if (c.id === 'suppAm' || c.id === 'suppPm') {
      return (
        <label className="flex min-h-11 cursor-pointer items-center gap-3">
          <input
            type="checkbox"
            className="check"
            checked={c.state === 'done'}
            onChange={(e) => void setSupplement(date, c.id === 'suppAm' ? 'am' : 'pm', e.target.checked)}
            data-testid={`check-tick-${c.id}`}
          />
          {name}
          <State c={c} />
        </label>
      );
    }
    if (c.id === 'weight') {
      return (
        <div className="flex flex-col gap-2">
          <div className="flex min-h-11 items-center gap-3">
            {name}
            <State c={c} />
            <button type="button" className="link min-h-11 shrink-0 cursor-pointer border-0 bg-transparent px-1 text-chalk" onClick={() => setWeighing((w) => !w)} data-testid="check-weight-open" aria-expanded={weighing}>
              {c.state === 'done' ? 'Change' : 'Add'}
            </button>
          </div>
          {weighing ? (
            <form
              className="flex items-center gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                void saveWeight();
              }}
            >
              <input
                autoFocus
                inputMode="decimal"
                value={kg}
                onChange={(e) => setKg(e.target.value)}
                onKeyDown={(e) => e.key === 'Escape' && setWeighing(false)}
                placeholder="Weight in kg"
                aria-label="Weight in kg"
                className="h-11 min-w-0 flex-1 rounded-full border-0 bg-slate-2 px-4 text-[16px] text-chalk placeholder:text-ash"
                data-testid="check-weight-input"
              />
              <button type="submit" className="h-11 shrink-0 cursor-pointer rounded-full border-0 bg-slate-2 px-4 text-chalk" data-testid="check-weight-save">
                Save
              </button>
            </form>
          ) : null}
        </div>
      );
    }
    if (c.id === 'photo' && c.state !== 'done') {
      return (
        <div className="flex min-h-11 items-center gap-3">
          {name}
          <State c={c} />
          <Link to="/progress" className="link inline-flex min-h-11 shrink-0 items-center px-1 text-chalk" data-testid="check-photo-take">
            Take
          </Link>
        </div>
      );
    }
    return (
      <div className="flex min-h-11 items-center gap-3">
        {name}
        <State c={c} />
      </div>
    );
  };

  return (
    <Tile label="Daily check" className={className} testId="tile-checks">
      <TileTitle note={`${done} of ${checks.length} done`}>Daily check</TileTitle>
      <ul className="m-0 flex list-none flex-col p-0" data-testid="checks">
        {checks.map((c) => (
          <li key={c.id} className="border-t border-line first:border-t-0" data-testid={`check-${c.id}`} data-state={c.state}>
            {row(c)}
          </li>
        ))}
      </ul>
      {said ? (
        <p className="m-0 text-[13px] text-bad" role="status">
          {said}
        </p>
      ) : null}
      {left && onTalk && isHosted() ? (
        <button type="button" onClick={() => onTalk(TELL_CLAUDE_LINE)} className="inline-flex h-11 cursor-pointer items-center self-start rounded-full border-0 bg-slate-2 px-4 text-chalk" data-testid="check-tell">
          Tell Claude
        </button>
      ) : null}
    </Tile>
  );
}
