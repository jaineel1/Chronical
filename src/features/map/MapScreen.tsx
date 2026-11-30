import type { CSSProperties } from 'react';
import { Link } from 'react-router';
import { Page } from '@/app/Shell';
import { useShellBar } from '@/app/shellContext';
import { usePillars } from '@/data/hooks';
import { PILLARS, PILLAR_LABEL, type Goal, type Milestone, type Pillar, type Routine, type VisionItem } from '@/data/types';
import { daysBetween, formatShortDate } from '@/lib/dates';
import { levelFromPoints } from '@/lib/game/level';
import { dueHint, goalProgressLabel, isMetric, nextDueMilestone } from '@/features/editors/lib/progress';
import { TextLink } from '@/features/editors/lib/ui';
import { useToday } from '@/features/editors/lib/useToday';
import { programStageLabel } from '@/features/programs/stages';
import { PixelSprite } from '@/ui/PixelSprite';
import { Bar, Empty, SectionHeader } from '@/ui/primitives';
import { PILLAR_ART, PILLAR_ICON } from '@/ui/sprites';
import { useMapData, useMapRoutines } from './queries';
import { SHIELD_MAP, shieldPalette } from './mapSprites';
import { shieldState, type ShieldState } from './shields';

/** The lowest region's fog: hatching in the hairline colour over the tile. */
const FOG: CSSProperties = { backgroundImage: 'repeating-linear-gradient(45deg, transparent 0 7px, var(--color-line) 7px 8px)' };

export function MapScreen() {
  useShellBar('Map', '5 regions, 20 districts');
  const pillars = usePillars();
  const data = useMapData();
  const today = useToday();
  const routines = useMapRoutines(today);

  if (!pillars || !data || !routines) return <Page wide>{null}</Page>;

  // Highest region first; the lowest one sits in fog until it levels.
  const regions = PILLARS.map((pillar, i) => ({ pillar, i, level: levelFromPoints(pillars[pillar]?.points ?? 0) })).sort(
    (a, b) => b.level - a.level || a.i - b.i,
  );
  const fogged = regions[regions.length - 1]?.pillar;
  const empty = data.goalCount === 0;

  return (
    <Page wide>
      {empty ? (
        <Empty action={<TextLink to="/edit/goals/new">Add a goal</TextLink>}>Put the first goal on the map.</Empty>
      ) : null}
      <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
        {regions.map(({ pillar, level }) => (
          <Region
            key={pillar}
            pillar={pillar}
            level={level}
            fog={pillar === fogged}
            goals={data.goals.filter((g) => g.pillar === pillar)}
            milestonesByGoal={data.milestonesByGoal}
            today={today}
            invite={!empty}
            routines={routines.routines}
            doneToday={routines.doneToday}
          />
        ))}
      </div>
      {routines.routines.length > 0 ? (
        <span className="px-1 text-[13px] text-ash">Shields: one per routine per week. Faint is spent. Red outline: today is not done.</span>
      ) : null}
      {!empty ? (
        <TextLink to="/edit/goals/new" className="px-1">
          Add a goal
        </TextLink>
      ) : null}
      <Vision items={data.vision} />
    </Page>
  );
}

function Region({
  pillar,
  level,
  fog,
  goals,
  milestonesByGoal,
  today,
  invite,
  routines,
  doneToday,
}: {
  pillar: Pillar;
  level: number;
  fog: boolean;
  goals: Goal[];
  milestonesByGoal: Map<string, Milestone[]>;
  today: string;
  /** Show "Add a Skin goal" in an empty region (not when the whole map is empty). */
  invite: boolean;
  routines: Routine[];
  doneToday: Set<string>;
}) {
  const dim = fog ? 'opacity-[0.55]' : '';
  const active = goals.filter((g) => g.status === 'active');
  const due = nextDueMilestone(
    active.flatMap((g) => milestonesByGoal.get(g.id) ?? []),
    today,
    daysBetween,
  );
  const label = PILLAR_LABEL[pillar];
  const own = routines.filter((r) => r.pillar === pillar);

  return (
    <section
      aria-labelledby={`region-${pillar}`}
      data-fog={fog ? 'true' : undefined}
      className="tile flex flex-col gap-3 px-[18px] py-4 lg:p-5"
      style={fog ? FOG : undefined}
    >
      <div className={`flex items-center gap-3 ${dim}`}>
        <PixelSprite map={PILLAR_ICON[pillar]} palette={{ x: PILLAR_ART[pillar] }} scale={3} />
        <h2 id={`region-${pillar}`} className="m-0 flex-1 font-display text-[17px] leading-[1.25] font-semibold">
          {label}
        </h2>
        <span className="figure text-[22px]" aria-label={`level ${level.toFixed(1)}`}>
          {level.toFixed(1)}
        </span>
      </div>
      <div className="flex flex-col gap-2">
        <div className={`flex flex-col gap-3 ${dim}`}>
          {goals.map((g) => (
            <GoalRow key={g.id} goal={g} milestones={milestonesByGoal.get(g.id) ?? []} today={today} />
          ))}
          {goals.length === 0 && invite ? <span className="text-ash">No {label} goal on the map yet.</span> : null}
          {due ? <span className="text-[13px] text-ash">{dueHint(due.milestone.title, due.days)}</span> : null}
          {pillar === 'MIND' ? (
            <Link to="/people" className="link self-start">
              Open the people tree
            </Link>
          ) : null}
          {own.length > 0 ? (
            <div className="flex flex-col gap-1 border-t border-line pt-3">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1" data-testid={`shields-${pillar}`}>
                {own.map((r) => (
                  <ShieldMark key={r.id} routine={r} state={shieldState(r, today, doneToday.has(r.id))} />
                ))}
              </div>
            </div>
          ) : null}
          <div className="flex items-center justify-between text-[14px]">
            <TextLink to={`/edit/goals/new?pillar=${pillar}`}>+ goal</TextLink>
            <TextLink to="/edit/routines">Options</TextLink>
          </div>
        </div>
        {fog ? <span className="text-[13px] text-ash">Still in fog. The lowest region clears as it levels.</span> : null}
      </div>
    </section>
  );
}

function ShieldMark({ routine, state }: { routine: Routine; state: ShieldState }) {
  const status = `${state.used ? 'shield spent' : 'shield ready'}${state.atRisk ? ', streak at risk' : ''}`;
  return (
    <PixelSprite
      map={SHIELD_MAP}
      palette={shieldPalette(state)}
      scale={2}
      label={`${routine.name}: ${status}`}
    />
  );
}

/** "3 of 5" for milestones, "7 of 12 km" style for one metric milestone, "done" for a finished goal. */
function progressLabel(goal: Goal, milestones: Milestone[]): { value: number; label: string } {
  const p = goalProgressLabel(goal, milestones);
  if (p.done || milestones.length === 0) return { value: p.value, label: p.label };
  const only = milestones.length === 1 ? milestones[0] : undefined;
  if (only && isMetric(only) && only.unit?.trim()) return { value: p.value, label: p.label };
  return { value: p.value, label: `${milestones.filter((m) => m.doneAt).length} of ${milestones.length}` };
}

function GoalRow({ goal, milestones, today }: { goal: Goal; milestones: Milestone[]; today: string }) {
  const p = progressLabel(goal, milestones);
  const stage = goal.status === 'active' ? programStageLabel(milestones, today) : undefined;
  return (
    <Link to={`/edit/goals/${goal.id}`} className="raised flex flex-col gap-1.5 rounded-inner bg-slate-2/60 px-3.5 py-3 text-chalk no-underline hover:bg-slate-2">
      <span className="flex items-start gap-2">
        <span className="line-clamp-2 min-w-0 flex-1 break-words">{goal.title}</span>
        {goal.targetDate ? <span className="shrink-0 text-[13px] text-ash">by {formatShortDate(goal.targetDate)}</span> : null}
      </span>
      {stage ? <span className="text-[13px] text-ash">{stage}</span> : null}
      <span className="flex items-center gap-3">
        <span className="flex min-w-0 flex-1">
          <Bar value={p.value * 100} max={100} pillar={goal.pillar} />
        </span>
        <span className="min-w-16 shrink-0 text-right text-[13px] text-ash">{p.label}</span>
      </span>
    </Link>
  );
}

function Vision({ items }: { items: VisionItem[] }) {
  return (
    <section aria-label="Vision" className="flex flex-col">
      <SectionHeader title="Vision" note={items.length ? `${items.length} on the board` : 'what the goals buy'} />
      <div className="sec-body flex flex-col">
        {items.map((v, i) => (
          <Link
            key={v.id}
            to={`/edit/goals/vision/${v.id}`}
            className={`flex items-start gap-3 py-2.5 text-chalk no-underline ${i > 0 ? 'border-t border-line' : ''}`}
          >
            {v.imageDataUrl ? <img src={v.imageDataUrl} alt="" className="h-12 w-12 shrink-0 rounded-chip object-cover" /> : null}
            <span className="flex min-w-0 flex-col gap-0.5">
              <span>{v.title}</span>
              {v.gives ? <span className="text-[13px] text-ash">Gives: {v.gives}</span> : null}
              {v.habitCost ? <span className="text-[13px]">Costs: {v.habitCost}</span> : null}
            </span>
          </Link>
        ))}
        <TextLink to="/edit/goals/vision/new" className="pt-2">
          Add to the vision board
        </TextLink>
      </div>
    </section>
  );
}
