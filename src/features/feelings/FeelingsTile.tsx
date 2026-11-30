import { TileTitle } from '@/features/console/bits';
import { Above, Tile } from '@/features/console/ui/Tile';
import { moodWord, timeOf, whenOf } from './lib';
import { MoodSteps } from './MoodSteps';
import { useKeepCheckin, useLatestCheckin } from './queries';

/**
 * Home: "How are you, really?" with the five steps (one press keeps a check-in, with undo) and the
 * last check-in in a line. The tile opens /feelings. Always shown: it is the invitation.
 */
export function FeelingsTile({ date, className = '' }: { date: string; className?: string; onTalk?: (line: string) => void }) {
  const last = useLatestCheckin();
  const { kept, error, keep, undo } = useKeepCheckin();
  const line = last
    ? `Last: ${moodWord(last.mood)}${last.feelings?.length ? `, ${last.feelings.slice(0, 2).join(', ')}` : ''}, ${whenOf(last.date, date)} ${timeOf(last.at)}`
    : last === null
      ? 'One press keeps how you are. Nothing is scored.'
      : '';
  return (
    <Tile label="Open Feelings" to="/feelings" className={className} testId="tile-feelings">
      <TileTitle>How are you, really?</TileTitle>
      <Above>
        <MoodSteps size="sm" label="How are you, really?" onPick={(mood) => void keep({ date, mood })} />
      </Above>
      <div className="flex min-h-11 items-center justify-between gap-3 text-[13px]" aria-live="polite">
        {kept ? (
          <>
            <span className="text-chalk" data-testid="feelings-kept">
              Kept: {moodWord(kept.mood)}
            </span>
            <Above>
              <button type="button" onClick={() => void undo()} className="link min-h-11 cursor-pointer border-0 bg-transparent px-1 text-chalk" data-testid="feelings-undo">
                Undo
              </button>
            </Above>
          </>
        ) : error ? (
          <span className="text-bad">{error}</span>
        ) : (
          <span className="min-w-0 truncate text-ash" data-testid="feelings-last">
            {line}
          </span>
        )}
      </div>
    </Tile>
  );
}
