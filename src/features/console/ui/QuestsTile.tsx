import { useLiveQuery } from 'dexie-react-hooks';
import { Link } from 'react-router';
import { useLatestBrief, useProfile } from '@/data/hooks';
import { dayLogRepo } from '@/data/repo';
import { PILLAR_LABEL, type DayLog, type Quest } from '@/data/types';
import { mostOverdue, overdueBy, quietNote } from '@/features/editors/lib/people';
import { useGoalsWithMilestones } from '@/features/editors/queries';
import { setQuestDone } from '@/features/morning/QuestList';
import { usePeople } from '@/features/people/queries';
import { addDays, daysBetween, formatShortDate } from '@/lib/dates';
import { sayDo, sayDoText } from '@/lib/game/sayDo';
import { PILLAR_BG, TileTitle, plural, useRingOnChange } from '../bits';
import { Tile } from './Tile';

/** A promise made out loud (`by: 'talk'`), with the day whose log holds it. */
interface KeptPromise {
  quest: Quest;
  date: string;
  /** Days past its day; 0 when it is due today. */
  late: number;
}

/** How far back an undone promise is still shown as late. */
const LATE_WINDOW = 14;

/**
 * Promises: every `by: 'talk'` quest on today's log, and the undone ones from the last two weeks
 * (late). They are kept on the day they are due, so they never come from the letter.
 */
function usePromises(date: string): KeptPromise[] | undefined {
  return useLiveQuery(async () => {
    const logs = await dayLogRepo.recent(LATE_WINDOW + 1, date);
    const out: KeptPromise[] = [];
    for (const log of logs) {
      const late = daysBetween(log.date, date);
      for (const q of log.quests ?? []) {
        if (q.by !== 'talk') continue;
        if (late === 0 || !q.done) out.push({ quest: q, date: log.date, late });
      }
    }
    return out.sort((a, b) => b.late - a.late);
  }, [date]);
}

/** "Kept 6 of 9 this week", from the last two weeks of promises; undefined while there is nothing to count. */
function useSayDo(date: string): string | undefined {
  return useLiveQuery(async () => sayDoText(sayDo(await dayLogRepo.recent(14, date), date)), [date]);
}

/**
 * The promises line for the Coming up tile's header, where the promises now live: "kept 6 of 9
 * promises"; undefined while nothing was promised this week.
 */
export function useSayDoNote(date: string): string | undefined {
  return useLiveQuery(async () => {
    const { week } = sayDo(await dayLogRepo.recent(14, date), date);
    return week.made ? `kept ${week.kept} of ${plural(week.made, 'promise')}` : undefined;
  }, [date]);
}

/** The letter's own quests: a promise on the same log belongs to its day, not to the letter. */
function letterQuests(quests: Quest[] | undefined): Quest[] {
  return (quests ?? []).filter((q) => q.by !== 'talk');
}

/**
 * The latest letter's quests and whether they are today's. A letter written on the night of a day
 * sets quests for the day after; a letter from before "Start fresh" sets none for the new game.
 */
function useLetterQuests(date: string): { brief: DayLog | null; quests: Quest[]; current: boolean; questDay?: string } | undefined {
  const brief = useLatestBrief();
  const profile = useProfile();
  if (brief === undefined || profile === undefined) return undefined;
  if (!brief) return { brief: null, quests: [], current: false };
  const questDay = addDays(brief.date, 1);
  const written = brief.repliedAt ?? brief.updatedAt;
  const beforeFresh = !!profile?.freshStartAt && written < profile.freshStartAt;
  return { brief, quests: letterQuests(brief.quests), current: questDay === date && !beforeFresh, questDay };
}

function lateNote(late: number): string {
  return late === 0 ? 'today' : late === 1 ? '1 day late' : `${late} days late`;
}

/** Promises (said to Claude, due today or late) and quests (from the last letter). Slate, 1x1. */
export function QuestsTile({ date, onOpen }: { date: string; onOpen(): void }) {
  const letter = useLetterQuests(date);
  const promises = usePromises(date) ?? [];
  const goals = useGoalsWithMilestones();
  // The letter's quests count only on their own day; an old letter's wait in the detail.
  const quests = [...promises.map((p) => p.quest), ...(letter?.current ? letter.quests : [])];
  const open = quests.filter((q) => !q.done);
  const active = (goals ?? []).filter((g) => g.goal.status === 'active');
  const ring = useRingOnChange(letter ? `${open.length}/${quests.length}` : undefined);
  const first = open[0];
  const kept = useSayDo(date);
  return (
    <Tile label="Open promises and quests" onOpen={onOpen} className={ring} testId="tile-quests">
      <TileTitle>Promises and quests</TileTitle>
      {quests.length ? (
        <>
          <span className="flex items-baseline gap-1.5">
            <span className="figure text-[34px]">{open.length}</span>
            <span className="text-[13px] text-ash">of {quests.length} open</span>
          </span>
          {first ? <p className="m-0 line-clamp-2 text-[13px] leading-snug">{first.text}</p> : <p className="m-0 text-[13px] text-good">All done</p>}
        </>
      ) : (
        <p className="m-0 text-[13px] leading-snug text-ash">
          {letter?.brief ? 'No quests for today. Ask Claude what to do now.' : "No quests yet. Tonight's letter brings the first ones."}
        </p>
      )}
      {kept ? (
        <span className="text-[13px] text-chalk" data-testid="say-do">
          {kept}
        </span>
      ) : null}
      <span className="mt-auto text-[13px] text-ash">{active.length ? plural(active.length, 'goal') + ' in play' : 'Say "set my goals"'}</span>
    </Tile>
  );
}

export function QuestsDetail({ date }: { date: string }) {
  const letter = useLetterQuests(date);
  const promises = usePromises(date);
  const goals = useGoalsWithMilestones();
  const people = usePeople();
  if (!letter || !promises || !goals || !people) return null;
  const { brief, quests, current, questDay } = letter;
  // Today's quests, or an older (or tomorrow's) letter named by its date.
  const questsTitle = !brief || current ? "Today's quests" : questDay && questDay > date ? 'For tomorrow, from tonight’s letter' : `From the letter of ${formatShortDate(brief.date)}`;
  const active = goals.filter((g) => g.goal.status === 'active');
  const reach = mostOverdue(people, date);
  const overdue = reach ? overdueBy(reach, date) : 0;

  return (
    <div className="flex flex-col gap-4">
      <section className="tile flex flex-col gap-2 p-4" aria-label="Promises" data-testid="promises">
        <TileTitle note={promises.length ? plural(promises.length, 'promise') : undefined}>Promises</TileTitle>
        {promises.length ? (
          <ul className="m-0 flex list-none flex-col p-0">
            {promises.map(({ quest: q, date: day, late }) => (
              <li key={`${day}-${q.id}`} className="border-t border-line first:border-t-0">
                <label className="flex min-h-[48px] cursor-pointer items-start gap-3 py-2.5">
                  <input type="checkbox" className="check mt-0.5" checked={q.done} onChange={(e) => void setQuestDone(day, q.id, e.target.checked)} />
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className={q.done ? 'text-ash line-through decoration-1' : ''}>{q.text}</span>
                    <span className={`text-[13px] ${late > 0 ? 'text-bad' : 'text-ash'}`}>{lateNote(late)}</span>
                  </span>
                </label>
              </li>
            ))}
          </ul>
        ) : (
          <p className="m-0 text-ash">Nothing promised for today. Tell Claude what you will do, and it is kept here on its day.</p>
        )}
      </section>

      <section className="tile flex flex-col gap-2 p-4" aria-label="Quests" data-testid="quests">
        <TileTitle note={brief && current ? `from ${formatShortDate(brief.date)}` : undefined}>{questsTitle}</TileTitle>
        {quests.length && brief ? (
          <ul className="m-0 flex list-none flex-col p-0">
            {quests.map((q) => (
              <li key={q.id} className="border-t border-line first:border-t-0">
                <label className="flex min-h-[48px] cursor-pointer items-start gap-3 py-2.5">
                  <input
                    type="checkbox"
                    className="check mt-0.5"
                    checked={q.done}
                    onChange={(e) => void setQuestDone(brief.date, q.id, e.target.checked)}
                  />
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className={q.done ? 'text-ash line-through decoration-1' : ''}>{q.text}</span>
                    {q.pillar || q.reward ? (
                      <span className="flex items-center gap-1.5 text-[13px] text-ash">
                        {q.pillar ? <i className={`inline-block h-2 w-2 rounded-full ${PILLAR_BG[q.pillar]}`} aria-hidden="true" /> : null}
                        {[q.pillar ? PILLAR_LABEL[q.pillar] : null, q.reward ? `reward: ${q.reward}` : null].filter(Boolean).join(', ')}
                      </span>
                    ) : null}
                  </span>
                </label>
              </li>
            ))}
          </ul>
        ) : (
          <p className="m-0 text-ash">No letter yet. Say "send tonight's log" this evening and the first quests arrive with the morning.</p>
        )}
      </section>

      <section className="tile flex flex-col gap-2 p-4" aria-label="Goals">
        <TileTitle note={active.length ? `${active.length} in play` : undefined}>Goals you set</TileTitle>
        {active.length ? (
          <ul className="m-0 flex list-none flex-col p-0">
            {active.map(({ goal, milestones }) => (
              <li key={goal.id} className="flex flex-col gap-0.5 border-t border-line py-2.5 first:border-t-0">
                <span className="flex items-center gap-2">
                  <i className={`inline-block h-2 w-2 shrink-0 rounded-full ${PILLAR_BG[goal.pillar]}`} aria-hidden="true" />
                  <span className="min-w-0">{goal.title}</span>
                </span>
                <span className="pl-4 text-[13px] text-ash">
                  {PILLAR_LABEL[goal.pillar]}
                  {goal.targetDate ? `, by ${formatShortDate(goal.targetDate)}` : ''}
                  {milestones.length ? `, ${plural(milestones.length, 'milestone')}` : ''}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="m-0 text-ash">No goals in play. Say "set my goals" and Claude works them out with you.</p>
        )}
      </section>

      {reach && overdue > 0 ? (
        <p className="m-0 flex flex-wrap items-baseline justify-between gap-x-4 px-1">
          <span>Reach out to {reach.name}</span>
          <span className="text-[13px] text-bad">{quietNote(reach, date)}</span>
        </p>
      ) : null}
      <div className="flex flex-wrap gap-3">
        <Link to="/morning" className="inline-flex h-11 items-center rounded-full bg-slate-2 px-4 text-chalk no-underline">
          Read the letter
        </Link>
        <Link to="/map" className="inline-flex h-11 items-center rounded-full bg-slate-2 px-4 text-chalk no-underline">
          Open the Map
        </Link>
      </div>
    </div>
  );
}
