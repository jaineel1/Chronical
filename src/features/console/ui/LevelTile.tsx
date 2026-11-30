import { Link } from 'react-router';
import { usePillars } from '@/data/hooks';
import { useRoutineLogs } from '@/features/campfire/queries';
import { skillBand } from '@/features/editors/lib/skills';
import { useActiveRoutines } from '@/features/morning/queries';
import { useSkills } from '@/features/you/queries';
import { formatStreak, streakFromLogs } from '@/lib/game/streaks';
import { formatToNext, playerSummary } from '@/lib/game/xp';
import { Count, RoundBar, TileTitle, useRingOnChange } from '../bits';
import { Tile } from './Tile';

/** The level, big, on bone: the figure that is glanced at. 1x1. */
export function LevelTile({ onOpen }: { onOpen(): void }) {
  const pillars = usePillars();
  const summary = pillars ? playerSummary(pillars) : undefined;
  const level = summary ? Math.floor(summary.level) : 0;
  const ring = useRingOnChange(summary ? Math.round(summary.level * 10) : undefined);
  return (
    <Tile tone="bone" label="Open level and skills" onOpen={onOpen} className={ring} testId="tile-level">
      <TileTitle tone="bone">Level</TileTitle>
      <span className="figure text-[56px]" data-testid="player-level">
        <Count value={level} format={(v) => String(Math.round(v))} />
      </span>
      <div className="mt-auto flex flex-col gap-1.5">
        <RoundBar value={summary?.toNext.current ?? 0} max={summary?.toNext.span || 1} tone="bone" label="Progress to the next level" />
        <span className="text-[13px] leading-snug text-bone-mute">{summary ? formatToNext(summary) : 'Log a night to start moving'}</span>
      </div>
    </Tile>
  );
}

/** The level in full, skills and streaks. */
export function LevelDetail({ date }: { date: string }) {
  const pillars = usePillars();
  const skills = useSkills();
  const routines = useActiveRoutines();
  const logs = useRoutineLogs();
  if (!skills || !routines || !logs) return null;
  const summary = pillars ? playerSummary(pillars) : undefined;
  const streaks = routines
    .map((r) => ({
      name: r.name,
      streak: streakFromLogs(r, logs, date, { todayPending: true }),
    }))
    .filter((r) => r.streak > 0)
    .sort((a, b) => b.streak - a.streak);

  return (
    <div className="flex flex-col gap-4">
      <div className="tile-bone flex items-end gap-5 p-5">
        <span className="figure text-[56px]">{summary ? Math.floor(summary.level) : 0}</span>
        <div className="flex min-w-0 flex-1 flex-col gap-1.5 pb-1">
          <RoundBar value={summary?.toNext.current ?? 0} max={summary?.toNext.span || 1} tone="bone" />
          <span className="text-[13px] text-bone-mute">
            {summary ? `${summary.level.toFixed(1)} on the curve, no cap. ${formatToNext(summary)}.` : 'Log a night to start moving.'}
          </span>
        </div>
      </div>

      <div className="tile flex flex-col gap-3 p-4">
        <TileTitle note="out of 100">Skills</TileTitle>
        {skills.length ? (
          skills.map((s) => (
            <div key={s.id} className="flex flex-col gap-1.5" data-testid="skill-row">
              <span className="flex items-baseline justify-between gap-3">
                <span className="min-w-0 truncate">{s.name}</span>
                <span className="shrink-0 text-[13px] text-ash">
                  <span className="text-chalk">{Math.round(s.level)}</span> {skillBand(s.level).toLowerCase()}
                </span>
              </span>
              <RoundBar value={s.level} max={100} thin />
            </div>
          ))
        ) : (
          <p className="m-0 text-ash">No skills yet. Say "set my current stats" and tell Claude what you can do today.</p>
        )}
      </div>

      <div className="tile flex flex-col gap-2 p-4">
        <TileTitle note={streaks.length ? `${streaks.length} running` : undefined}>Streaks</TileTitle>
        {streaks.length ? (
          <ul className="m-0 flex list-none flex-col p-0">
            {streaks.map((s) => (
              <li key={s.name} className="flex items-baseline justify-between gap-3 border-t border-line py-2 first:border-t-0">
                <span className="min-w-0 truncate">{s.name}</span>
                <span className="shrink-0 text-ash">{formatStreak(s.streak)}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="m-0 text-ash">No streak is running. Tick a routine today to start one.</p>
        )}
      </div>
      <Link to="/you" className="inline-flex h-11 items-center self-start rounded-full bg-slate-2 px-4 text-chalk no-underline">
        Open You
      </Link>
    </div>
  );
}
