import { RoundBar, TileTitle, plural } from '@/features/console/bits';
import { useVoiceSession } from '@/features/console/sessionContext';
import { Tile } from '@/features/console/ui/Tile';
import { dayTotals, figureOf, measures, whole } from './lib/day';
import { usePortions, useTargets, useToday } from './queries';

/**
 * Home: today's calories and protein against the targets, and how many portions are logged. With
 * nothing logged it invites the first line when Claude is on the page, and is absent otherwise.
 */
export function FoodTile({ className = '' }: { date: string; className?: string; onTalk?: (line: string) => void }) {
  const today = useToday();
  const portions = usePortions(today);
  const targets = useTargets();
  const session = useVoiceSession();
  if (!portions) return null;
  if (!portions.length) {
    if (!session?.online) return null;
    return (
      <Tile label="Open Food" to="/food" className={className} testId="tile-food">
        <TileTitle>Food</TileTitle>
        <p className="m-0 text-[15px] text-ash" data-testid="tile-food-invite">
          Tell Claude what you ate.
        </p>
      </Tile>
    );
  }
  const totals = dayTotals(portions.map((p) => p.meal));
  const [kcal, protein] = measures(totals.total, targets) as [ReturnType<typeof measures>[number], ReturnType<typeof measures>[number]];
  return (
    <Tile label="Open Food" to="/food" className={className} testId="tile-food">
      <TileTitle note={plural(portions.length, 'portion')}>Food</TileTitle>
      <div className="flex flex-col gap-3">
        {[kcal, protein].map((m) => (
          <div key={m.key} className="flex flex-col gap-1.5" data-testid={`tile-food-${m.key}`}>
            <div className="flex items-baseline justify-between gap-3">
              <span className="text-[13px] text-ash">{m.label}</span>
              <span>
                <span className="figure text-[22px]">{figureOf(m.key, m.eaten)}</span>
                <span className="text-[13px] text-ash">{m.target !== undefined ? ` of ${whole(m.target)} ${m.unit}` : ` ${m.unit}`}</span>
              </span>
            </div>
            {m.target !== undefined ? <RoundBar value={m.eaten} max={m.target} thin label={`${m.label} eaten of target`} /> : null}
          </div>
        ))}
      </div>
    </Tile>
  );
}
