import { useState } from 'react';
import { useDayLog, useProfile } from '@/data/hooks';
import { readClipboard } from '@/lib/clipboard';
import { applyHealthLine } from './apply';
import { copiedToHealthLine } from './copied';
import { TileTitle } from '@/features/console/bits';
import { Tile } from '@/features/console/ui/Tile';
import { groupDigits, stepsRing } from './stepsRing';

/** Today's steps as a ring. Opens Apple Health, where a line from the Shortcut is filed. */
export function StepsTile({ date, className = '' }: { date: string; className?: string }) {
  const log = useDayLog(date);
  const profile = useProfile();
  const r = stepsRing(log?.steps, profile?.settings.targets?.steps, log?.fromHealth?.steps !== undefined);
  const radius = 44;
  const c = 2 * Math.PI * radius;
  const [said, setSaid] = useState('');
  /** One press: what the Shortcut copied is read and filed here, with no call and no other screen. */
  async function take() {
    const copied = await readClipboard();
    if (copied === undefined) return setSaid('This view did not let Chronicle read what you copied. Tap Paste if your phone asks.');
    const line = copiedToHealthLine(copied);
    const res = line ? await applyHealthLine(line, { today: date }) : null;
    if (!res || !res.kept.length) return setSaid('No step count was copied. Run your Health shortcut, then tap here.');
    setSaid(res.changed ? 'Updated from Health.' : 'Already up to date.');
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
      {said ? (
        <p className="m-0 text-[13px] text-ash" role="status" data-testid="steps-said">
          {said}
        </p>
      ) : null}
    </Tile>
  );
}
