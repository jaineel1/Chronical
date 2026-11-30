import { useRef, useState } from 'react';
import { useDayLog, useProfile } from '@/data/hooks';
import { readClipboard } from '@/lib/clipboard';
import { applyHealthLine } from './apply';
import { copiedToHealthLine } from './copied';
import { TileTitle } from '@/features/console/bits';
import { Above, Tile } from '@/features/console/ui/Tile';
import { groupDigits, stepsRing } from './stepsRing';

const BLOCKED_KEY = 'chronicle.steps.noClipboard';

function readBlocked(): boolean {
  try {
    return localStorage.getItem(BLOCKED_KEY) === '1';
  } catch {
    return false;
  }
}

/** Today's steps as a ring. Opens Apple Health, where a line from the Shortcut is filed. */
export function StepsTile({ date, className = '' }: { date: string; className?: string }) {
  const log = useDayLog(date);
  const profile = useProfile();
  const r = stepsRing(log?.steps, profile?.settings.targets?.steps, log?.fromHealth?.steps !== undefined);
  const radius = 44;
  const c = 2 * Math.PI * radius;
  const [said, setSaid] = useState('');
  const [blocked, setBlocked] = useState(readBlocked);
  const [draft, setDraft] = useState('');
  const box = useRef<HTMLInputElement>(null);
  /** One press: what the Shortcut copied is read and filed here, with no call and no other screen. */
  async function file(copied: string) {
    const line = copiedToHealthLine(copied);
    const res = line ? await applyHealthLine(line, { today: date }) : null;
    if (!res || !res.kept.length) return setSaid('No step count in that. Run your Health shortcut first.');
    setSaid(res.changed ? 'Updated from Health.' : 'Already up to date.');
  }
  async function take() {
    if (blocked) {
      // Inside the press, so the phone brings up the keyboard and its Paste.
      box.current?.focus();
      return;
    }
    const copied = await readClipboard();
    if (copied === undefined) {
      setBlocked(true);
      try {
        localStorage.setItem(BLOCKED_KEY, '1');
      } catch {
        /* no storage in this view */
      }
      setSaid('Tap the box, then Paste.');
      return;
    }
    await file(copied);
  }
  const note = r.steps ? (r.left ? `${groupDigits(r.left)} to go` : 'Target met') : 'None yet';
  return (
    <Tile label="Update steps from what you copied" onOpen={() => void take()} className={className} testId="steps-tile">
      <TileTitle note={note}>Steps</TileTitle>
      <div className="flex items-center gap-4">
        <div
          className="relative grid h-[96px] w-[96px] shrink-0 place-items-center"
          role="img"
          aria-label={`${groupDigits(r.steps)} of ${groupDigits(r.target)} steps`}
          data-testid="steps-ring"
          data-share={r.share}
        >
          <svg viewBox="0 0 100 100" className="absolute inset-0 h-full w-full -rotate-90" aria-hidden="true" focusable="false">
            <circle cx="50" cy="50" r={radius} fill="none" strokeWidth="9" className="stroke-slate-2" />
            <circle
              cx="50"
              cy="50"
              r={radius}
              fill="none"
              strokeWidth="9"
              strokeLinecap="round"
              className="stroke-ember"
              strokeDasharray={`${Math.max(c * r.share, 0.01)} ${c}`}
            />
          </svg>
          <span className="figure relative text-[22px]" data-testid="steps-count">
            {r.steps >= 10000 ? `${(r.steps / 1000).toFixed(1)}k` : groupDigits(r.steps)}
          </span>
        </div>
        <p className="m-0 text-[13px] text-ash">
          {`of ${groupDigits(r.target)}`}
          {r.steps && r.fromHealth ? <><br />from Health</> : null}
        </p>
      </div>
      {blocked ? (
        <Above>
          <input
            ref={box}
            inputMode="numeric"
            value={draft}
            placeholder="Paste steps here"
            aria-label="Paste steps here"
            className="h-11 w-full rounded-full border-0 bg-slate-2 px-4 text-[16px] text-chalk placeholder:text-ash"
            data-testid="steps-box"
            onPaste={(e) => {
              const t = e.clipboardData?.getData('text') ?? '';
              if (!t.trim()) return;
              e.preventDefault();
              setDraft('');
              e.currentTarget.blur();
              void file(t);
            }}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key !== 'Enter' || !draft.trim()) return;
              const t = draft;
              setDraft('');
              e.currentTarget.blur();
              void file(t);
            }}
          />
        </Above>
      ) : null}
      {said ? (
        <p className="m-0 text-[13px] text-ash" role="status" data-testid="steps-said">
          {said}
        </p>
      ) : null}
    </Tile>
  );
}
