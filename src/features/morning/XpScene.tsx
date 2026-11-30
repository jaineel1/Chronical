import { useLatestBrief } from '@/data/hooks';
import { formatToNext, type PlayerSummary } from '@/lib/game/xp';
import { PixelSprite } from '@/ui/PixelSprite';
import { SUN_MAP } from '@/ui/sprites';
import { ProgressLine } from '@/features/campfire/parts';
import '@/theme/anim-fire.css';
import { SUN_HORIZON_TOP, sunTop, todaysQuestProgress } from './sun';

/** The sun in the accent: it is the one warm thing in the level tile. */
const SUN_PALETTE_EMBER = { x: '#ff8a1f' } as const;

/**
 * The level tile: the player's level as a big figure, progress to the next level, and the sun on the
 * right. A bone tile 112px high, so the sun's track is fixed. The sun climbs from the horizon as today's
 * quests on the latest brief are done, moving in steps.
 */
export function XpScene({ summary }: { summary: PlayerSummary | undefined }) {
  const text = summary ? formatToNext(summary) : '';
  const value = summary && summary.toNext.span > 0 ? summary.toNext.current / summary.toNext.span : 0;
  const source = useLatestBrief();
  const quests = todaysQuestProgress(source);
  // Until the brief is read, the sun waits on the horizon; it then climbs to where the day stands.
  const top = source === undefined ? SUN_HORIZON_TOP : sunTop(quests.done, quests.total);
  return (
    <div className="tile-bone relative h-28 shrink-0 overflow-hidden" data-testid="xp-scene">
      <PixelSprite map={SUN_MAP} palette={SUN_PALETTE_EMBER} scale={3} className="sun-move absolute right-7" style={{ top }} />
      <div aria-hidden="true" className="absolute right-4 top-[94px] h-px w-[47px] bg-bone-ink/20" />
      <div className="absolute inset-y-0 left-5 right-[84px] flex items-center gap-5 lg:left-6">
        {summary ? (
          <div className="flex shrink-0 flex-col">
            <span className="text-[13px] text-bone-mute">Level</span>
            <span className="figure text-[56px]">{Math.floor(summary.level)}</span>
          </div>
        ) : null}
        <div className="flex min-w-0 flex-1 flex-col gap-2 pt-4">
          <span className="text-[13px] text-bone-mute" data-testid="xp-line">
            {text}
          </span>
          <ProgressLine value={value} label={`Level progress ${Math.round(value * 100)} percent`} />
        </div>
      </div>
    </div>
  );
}
