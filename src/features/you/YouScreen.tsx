import { Fragment, useState, type KeyboardEvent } from 'react';
import { Link } from 'react-router';
import { Page } from '@/app/Shell';
import { useShellBar } from '@/app/shellContext';
import { usePillars, useProfile, useSubStats } from '@/data/hooks';
import { PILLARS, PILLAR_LABEL, SUBSTATS, type Pillar, type PillarState, type Skill, type SubStatState } from '@/data/types';
import { dayNumber } from '@/lib/dates';
import { levelFromPoints, playerPoints } from '@/lib/game/level';
import { playerSummary } from '@/lib/game/xp';
import { nextMilestoneLine, skillBand } from '@/features/editors/lib/skills';
import { TextLink } from '@/features/editors/lib/ui';
import { Button, Empty, SectionHeader, StatRow } from '@/ui/primitives';
import { ProgressTeaser } from '@/features/progress/ProgressTeaser';
import { XpScene } from '@/features/morning/XpScene';
import { Achievements } from './Achievements';
import { RankPanel } from './RankPanel';
import { useSkills } from './queries';

/** Onest at 15px averages a little under 7.5px a character. */
const CHAR_PX = 7.5;

export function YouScreen() {
  const profile = useProfile();
  const pillars = usePillars();
  const subs = useSubStats();
  const skills = useSkills();
  const [ranking, setRanking] = useState(false);

  const level = pillars ? Math.floor(levelFromPoints(playerPoints(PILLARS.map((p) => pillars[p]?.points ?? 0)))) : undefined;
  const day = profile?.startedAt ? dayNumber(profile.startedAt, profile.settings.rolloverHour) : undefined;
  useShellBar('You', level !== undefined && day !== undefined ? `Level ${level}, day ${day}` : undefined);

  if (!pillars || !subs || !skills) return <Page wide>{null}</Page>;

  return (
    <Page wide>
      <div className="grid grid-cols-1 gap-3 lg:grid-cols-2 lg:items-start">
        <div className="flex min-w-0 flex-col gap-3">
          <XpScene summary={playerSummary(pillars)} />
          <Pillars pillars={pillars} subs={subs} />
          <ProgressTeaser />
        </div>
        <div className="flex min-w-0 flex-col gap-3">
          <Skills skills={skills} ranking={ranking} onRank={() => setRanking((v) => !v)} />
          {ranking ? <RankPanel onClose={() => setRanking(false)} /> : null}
          <Achievements />
        </div>
      </div>
      <p className="m-0 px-1 pt-1 text-[13px] text-ash">Wardrobe opens in chapter 3, with your real clothes.</p>
      <TextLink to="/edit" className="px-1">
        Edit your world
      </TextLink>
    </Page>
  );
}

function Pillars({ pillars, subs }: { pillars: Record<Pillar, PillarState>; subs: SubStatState[] }) {
  // The first pillar starts open, as on the character sheet.
  const [open, setOpen] = useState<ReadonlySet<Pillar>>(() => new Set<Pillar>([PILLARS[0]!]));
  const toggle = (p: Pillar) =>
    setOpen((cur) => {
      const next = new Set(cur);
      if (next.has(p)) next.delete(p);
      else next.add(p);
      return next;
    });

  return (
    <section aria-label="Pillars" className="flex flex-col">
      <SectionHeader title="Pillars" note="no level cap" />
      <div className="sec-body flex flex-col">
        {PILLARS.map((p) => {
          const expanded = open.has(p);
          const onKey = (e: KeyboardEvent) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              toggle(p);
            }
          };
          return (
            <Fragment key={p}>
              <div
                role="button"
                tabIndex={0}
                aria-expanded={expanded}
                aria-controls={`substats-${p}`}
                aria-label={`${PILLAR_LABEL[p]}, level ${levelFromPoints(pillars[p]?.points ?? 0).toFixed(1)}`}
                onClick={() => toggle(p)}
                onKeyDown={onKey}
                className="-mx-2 flex min-h-11 cursor-pointer items-center rounded-inner px-2 hover:bg-slate-2/60"
              >
                <div className="min-w-0 flex-1">
                  <StatRow pillar={p} name={PILLAR_LABEL[p]} value={levelFromPoints(pillars[p]?.points ?? 0)} />
                </div>
              </div>
              {expanded ? (
                <div id={`substats-${p}`} className="flex flex-col gap-2 pb-2">
                  {SUBSTATS[p].map((name) => {
                    const s = subs.find((x) => x.pillar === p && x.name === name);
                    return <StatRow key={name} sub pillar={p} name={name} value={levelFromPoints(s?.points ?? 0)} />;
                  })}
                </div>
              ) : null}
            </Fragment>
          );
        })}
      </div>
    </section>
  );
}

function Skills({ skills, ranking, onRank }: { skills: Skill[]; ranking: boolean; onRank: () => void }) {
  const longest = skills.reduce((m, s) => Math.max(m, s.name.length), 0);
  const nameWidth = Math.min(136, Math.max(84, longest * CHAR_PX + 4));
  const milestone = nextMilestoneLine(skills);

  return (
    <section aria-label="Skills" className="flex flex-col">
      <SectionHeader title="Skills, ranked by Claude" note="out of 100" />
      {skills.length === 0 ? (
        <div className="sec-body">
          <Empty action={<TextLink to="/edit/skills/new">Add a skill</TextLink>}>Add a skill the game master can rank.</Empty>
        </div>
      ) : (
        <div className="sec-body flex flex-col">
          {skills.map((s) => (
            <Link key={s.id} to={`/edit/skills/${s.id}`} className="-mx-2 flex min-h-10 items-center rounded-inner px-2 text-chalk no-underline hover:bg-slate-2/60 [&>*]:flex-1" aria-label={`${s.name}, ${Math.round(s.level)} of 100, ${skillBand(s.level)}`}>
              <StatRow
                name={s.name}
                value={s.level}
                max={100}
                nameWidth={nameWidth}
                format={(v) => String(Math.round(v))}
                trailing={<span className="w-[68px] shrink-0 text-right text-[13px] text-ash">{skillBand(s.level).toLowerCase()}</span>}
              />
            </Link>
          ))}
          <div className="mt-2 flex items-center justify-between gap-3 border-t border-line pt-3">
            <span className="min-w-0 text-[13px] text-ash">{milestone ?? 'Claude writes the next milestone for each skill when it ranks them.'}</span>
            <Button variant="outline" onClick={onRank} aria-expanded={ranking} className="shrink-0">
              Rank again
            </Button>
          </div>
        </div>
      )}
    </section>
  );
}
