import { useState } from 'react';
import { useNavigate } from 'react-router';
import { useDayLog, useProfile } from '@/data/hooks';
import { readClipboard } from '@/lib/clipboard';
import { TileTitle } from '@/features/console/bits';
import { Above, Tile } from '@/features/console/ui/Tile';
import { Button } from '@/ui/primitives';
import { applyHealthLine } from './apply';
import { healthFiledText } from './filedText';
import { groupDigits, stepsRing } from './stepsRing';

/** Today's steps as a ring. Opens Apple Health, where a line from the Shortcut is filed. */
export function StepsTile({ date, className = '' }: { date: string; className?: string }) {
  const log = useDayLog(date);
  const profile = useProfile();
  const r = stepsRing(log?.steps, profile?.settings.targets?.steps, log?.fromHealth?.steps !== undefined);
  const radius = 44;
  const c = 2 * Math.PI * radius;
  const navigate = useNavigate();
  const [said, setSaid] = useState('');
  async function paste() {
    const text = (await readClipboard())?.trim();
    if (!text) {
      // The phone did not let the page read what was copied: the paste box on Apple Health takes it.
      navigate('/health');
      return;
    }
    const res = await applyHealthLine(text, { today: date });
    setSaid(res ? healthFiledText(res.kept, res.refused) : 'What was copied is not a Health line. Run the shortcut first.');
  }
  const note = r.steps ? (r.left ? `${groupDigits(r.left)} to go` : 'Target met') : 'None yet';
  return (
    <Tile label="Open Apple Health" to="/health" className={className} testId="steps-tile">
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
          {r.steps ? `of ${groupDigits(r.target)}` : 'Run your Health shortcut, then paste its line here.'}
          {r.steps && r.fromHealth ? <><br />from Health</> : null}
        </p>
      </div>
      <Above className="flex flex-col items-start gap-1">
        <Button variant="outline" onClick={() => void paste()} data-testid="steps-paste">
          Paste from Health
        </Button>
        {said ? (
          <p className="m-0 text-[13px] text-ash" role="status" data-testid="steps-said">
            {said}
          </p>
        ) : null}
      </Above>
    </Tile>
  );
}
