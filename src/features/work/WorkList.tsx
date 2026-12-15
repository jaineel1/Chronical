import { Link } from 'react-router';
import { Page } from '@/app/Shell';
import { useShellBar } from '@/app/shellContext';
import { PROJECT_NAME_CHARS, projectRepo, statusOf, type ProjectWithTotals } from '@/data/projectRepo';
import { useVoiceSession } from '@/features/console/sessionContext';
import { AddLine } from '@/features/study/AddLine';
import { Button, Tile } from '@/ui/primitives';
import { dueText, hoursText, STATUS_WORD } from './lib';
import { needsTime } from './part';
import type { PushSummary } from '@/data/pushRepo';
import { dayLabel } from '@/features/trackers/lib/format';
import { usePushSummaries, useProjects, useToday } from './queries';
import { WeekBars } from './WeekBars';

/** What "Ask Claude what to work on" says. */
export const ASK_WORK = 'Which project should I put time into today? Start from the nearest due date and the hours I have put in this week.';

/** "9 commits Mon 14 Dec, 46 in 7 days". */
export function pushText(sum: PushSummary, today: string): string {
  if (!sum.last) return '';
  const n = (c: number) => `${c} ${c === 1 ? 'commit' : 'commits'}`;
  return `Pushed: ${n(sum.last.commits)} ${dayLabel(sum.last.date, today).toLowerCase()}, ${sum.week} in 7 days`;
}

function ProjectRow({ t, today, max, pushed, quiet = false }: { t: ProjectWithTotals; today: string; max: number; pushed?: PushSummary; quiet?: boolean }) {
  const p = t.project;
  const status = statusOf(p);
  const meta = [p.client, quiet ? STATUS_WORD[status] : dueText(p, today)].filter(Boolean).join(', ');
  return (
    <li className="border-t border-line first:border-t-0">
      <Link to={`/work/${p.id}`} className={`flex min-h-11 items-center justify-between gap-3 py-2.5 no-underline ${quiet ? 'text-ash hover:text-chalk' : 'text-chalk hover:text-chalk'}`} data-testid="project-row">
        <span className="flex min-w-0 flex-col gap-0.5">
          <span className="font-medium leading-snug">{p.name}</span>
          {meta ? <span className="text-[13px] text-ash">{meta}</span> : null}
          <span className="text-[13px] text-ash">
            {hoursText(t.weekMinutes)} this week, {hoursText(t.totalMinutes)} in total
          </span>
          {pushed?.last ? (
            <span className="text-[13px] text-ash" data-testid="project-pushed">
              {pushText(pushed, today)}
            </span>
          ) : null}
        </span>
        {quiet ? null : <WeekBars weeks={t.weeks} max={max} name={p.name} />}
      </Link>
    </li>
  );
}

/** `/work`: active projects, nearest due date first, with hours; paused and done below, quiet. No model call. */
export function WorkList() {
  const today = useToday();
  const all = useProjects(today);
  const archived = useProjects(today, true);
  const pushed = usePushSummaries(today);
  const session = useVoiceSession();
  const active = (all ?? []).filter((t) => statusOf(t.project) === 'active');
  const rest = (all ?? []).filter((t) => statusOf(t.project) !== 'active');
  const week = active.reduce((a, t) => a + t.weekMinutes, 0);
  useShellBar('Work', all?.length ? `${hoursText(week)} this week` : '');
  if (all === undefined) return <Page>{null}</Page>;
  const need = needsTime(active, today);
  const max = Math.max(0, ...active.flatMap((t) => t.weeks));
  const canAsk = !!session?.online;

  return (
    <Page>
      <div className="flex flex-col gap-3" data-testid="work-page">
        {need ? (
          <Tile tone="bone" title="Needs time" note={dueText(need.project, today)} data-testid="work-needs">
            <Link to={`/work/${need.project.id}`} className="link self-start font-display text-[22px] font-semibold leading-tight">
              {need.project.name}
            </Link>
            <p className="m-0 text-[14px] text-bone-mute">
              {hoursText(need.weekMinutes)} this week{need.project.client ? `, for ${need.project.client}` : ''}.
            </p>
          </Tile>
        ) : null}

        <Tile title="Active" note={active.length ? `${active.length}` : undefined} data-testid="work-active">
          {active.length ? (
            <ul className="m-0 flex list-none flex-col p-0">
              {active.map((t) => (
                <ProjectRow key={t.project.id} t={t} today={today} max={max} pushed={pushed?.get(t.project.id)} />
              ))}
            </ul>
          ) : (
            <p className="m-0 max-w-[60ch] text-ash" data-testid="work-empty">
              Tell Claude what you are working on, for example "Clinic site for Bloomsberg, due 20 Dec, done when it is live". Then say the hours as you go. Or add a project here.
            </p>
          )}
          {canAsk && active.length ? (
            <div className="pt-1">
              <Button type="button" onClick={() => session.ask(ASK_WORK)} data-testid="work-ask">
                Ask Claude what to work on
              </Button>
            </div>
          ) : null}
          <AddLine label="Add a project" placeholder="Add a project" max={PROJECT_NAME_CHARS} onAdd={(name) => projectRepo.add({ name })} testId="add-project" />
        </Tile>

        {rest.length ? (
          <Tile title="Paused and done" note={`${rest.length}`} data-testid="work-rest">
            <ul className="m-0 flex list-none flex-col p-0">
              {rest.map((t) => (
                <ProjectRow key={t.project.id} t={t} today={today} max={max} pushed={pushed?.get(t.project.id)} quiet />
              ))}
            </ul>
          </Tile>
        ) : null}

        {archived?.length ? (
          <Tile data-testid="work-archived">
            <details>
              <summary className="flex min-h-11 cursor-pointer items-center justify-between gap-3">
                <span className="font-display text-[17px] font-semibold">Put away</span>
                <span className="text-[13px] text-ash">{archived.length}</span>
              </summary>
              <ul className="m-0 flex list-none flex-col p-0">
                {archived.map((t) => (
                  <li key={t.project.id} className="flex items-center justify-between gap-3 border-t border-line first:border-t-0">
                    <span className="py-2 text-ash">{t.project.name}</span>
                    <Button variant="text" type="button" className="min-h-11" onClick={() => void projectRepo.archive(t.project.id, false)} aria-label={`Bring back ${t.project.name}`}>
                      Bring back
                    </Button>
                  </li>
                ))}
              </ul>
            </details>
          </Tile>
        ) : null}
      </div>
    </Page>
  );
}
