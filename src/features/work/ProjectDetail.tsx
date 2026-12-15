import { useState } from 'react';
import { useParams } from 'react-router';
import { Page } from '@/app/Shell';
import { useShellBar } from '@/app/shellContext';
import { cleanLink, projectRepo, statusOf, type ProjectStatus } from '@/data/projectRepo';
import { dayLabel } from '@/features/trackers/lib/format';
import { BackLink, Button, Chip, Tile } from '@/ui/primitives';
import { dueText, hoursText, sessionText, STATUS_WORD } from './lib';
import { ProjectForm } from './ProjectForm';
import { summarise } from '@/data/pushRepo';
import { usePushes, useProject, useRemoveSession, useToday } from './queries';
import { SessionForm, type SessionValues } from './SessionForm';
import { WeekBars } from './WeekBars';

const STATUSES: ProjectStatus[] = ['active', 'paused', 'done'];

/** Days with their sessions, the latest day first. */
function byDay<T extends { date: string }>(rows: readonly T[]): { date: string; rows: T[] }[] {
  const map = new Map<string, T[]>();
  for (const r of rows) map.set(r.date, [...(map.get(r.date) ?? []), r]);
  return [...map.entries()].sort((a, b) => b[0].localeCompare(a[0])).map(([date, rs]) => ({ date, rows: rs }));
}

/** `/work/:id`: one project: what done means, its link, its hours, every session by day (fixable in place), status. */
export function ProjectDetail() {
  const { id } = useParams();
  const today = useToday();
  const data = useProject(id, today);
  const { removed, remove, undo } = useRemoveSession();
  const pushes = usePushes(id);
  const [allPushes, setAllPushes] = useState(false);
  const [editingProject, setEditingProject] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const p = data?.totals.project;
  useShellBar(p?.name ?? 'Project', p ? (dueText(p, today) ?? '') : '');
  if (data === undefined) return <Page>{null}</Page>;
  if (data === null || !p) {
    return (
      <Page>
        <BackLink to="/work">All projects</BackLink>
        <p className="m-0 text-ash" data-testid="project-missing">
          This project is not here any more.
        </p>
      </Page>
    );
  }
  const t = data.totals;
  const status = statusOf(p);
  const link = p.link ? cleanLink(p.link) : undefined;
  const days = byDay(data.sessions);

  async function saveNew(v: SessionValues) {
    await projectRepo.addSession({ projectId: p!.id, date: v.date, minutes: v.minutes, text: v.text, by: 'you' });
    setAdding(false);
  }

  async function saveEdit(sid: string, v: SessionValues) {
    await projectRepo.updateSession(sid, v);
    setEditing(null);
  }

  return (
    <Page>
      <BackLink to="/work">All projects</BackLink>
      <div className="flex flex-col gap-3 pb-4" data-testid="project-page">
        <Tile data-testid="project-head">
          <h2 className="m-0 font-display text-[22px] font-semibold leading-tight">{p.name}</h2>
          <p className="m-0 text-[13px] text-ash">
            {[p.client ? `For ${p.client}` : undefined, dueText(p, today), p.archivedAt ? 'put away' : undefined].filter(Boolean).join(', ') || 'No client or due date yet'}
          </p>
          <div className="flex flex-wrap items-end gap-x-8 gap-y-3 pt-1">
            <span className="flex flex-col">
              <span className="text-[13px] text-ash">This week</span>
              <span className="figure text-[34px] leading-none" data-testid="project-week">
                {hoursText(t.weekMinutes)}
              </span>
            </span>
            <span className="flex flex-col">
              <span className="text-[13px] text-ash">In total</span>
              <span className="figure text-[22px] leading-none" data-testid="project-total">
                {hoursText(t.totalMinutes)}
              </span>
            </span>
            <WeekBars weeks={t.weeks} max={Math.max(...t.weeks)} name={p.name} />
          </div>
          {p.outcome ? (
            <p className="m-0 pt-1" data-testid="project-outcome-text">
              <span className="text-ash">Done means: </span>
              {p.outcome}
            </p>
          ) : null}
          {link ? (
            <a href={link} target="_blank" rel="noopener noreferrer" className="link self-start break-all text-[14px]" data-testid="project-link-out">
              {link.replace(/^https?:\/\//, '').replace(/\/$/, '')}
            </a>
          ) : null}
          <div className="flex flex-wrap gap-2 pt-1" role="group" aria-label="Status">
            {STATUSES.map((s) => (
              <Chip key={s} active={status === s} onClick={() => void projectRepo.setStatus(p.id, s)}>
                {STATUS_WORD[s]}
              </Chip>
            ))}
          </div>
          {editingProject ? (
            <ProjectForm project={p} onDone={() => setEditingProject(false)} />
          ) : (
            <div className="flex flex-wrap items-center gap-x-5">
              <Button variant="text" type="button" className="min-h-11" onClick={() => setEditingProject(true)} data-testid="project-edit">
                Edit details
              </Button>
              <Button variant="text" type="button" className="min-h-11" onClick={() => void projectRepo.archive(p.id, !p.archivedAt)} data-testid="project-archive">
                {p.archivedAt ? 'Bring it back' : 'Put away'}
              </Button>
            </div>
          )}
        </Tile>

        <Tile
          title="Sessions"
          note={data.sessions.length ? `${data.sessions.length}` : undefined}
          action={
            !adding ? (
              <Button type="button" variant="primary" onClick={() => setAdding(true)} data-testid="session-add">
                Add a session
              </Button>
            ) : undefined
          }
          data-testid="project-sessions"
        >
          {removed ? (
            <div className="flex min-h-11 items-center justify-between gap-3 text-[14px]" aria-live="polite" data-testid="session-removed">
              <span>Removed {sessionText(removed.minutes)}.</span>
              <Button type="button" variant="text" className="min-h-11" onClick={() => void undo()} data-testid="session-undo">
                Undo
              </Button>
            </div>
          ) : null}
          {adding ? <SessionForm initial={{ date: today }} saveLabel="Add" onSave={saveNew} onCancel={() => setAdding(false)} /> : null}
          {days.length ? (
            <div className="flex flex-col">
              {days.map((d) => (
                <div key={d.date} className="border-t border-line py-1 first:border-t-0" data-testid="session-day">
                  <div className="flex items-baseline justify-between gap-3 pt-1.5">
                    <span className="text-[13px] text-ash">{dayLabel(d.date, today)}</span>
                    <span className="text-[13px] text-ash">{sessionText(d.rows.reduce((a, r) => a + r.minutes, 0))}</span>
                  </div>
                  <ul className="m-0 flex list-none flex-col p-0">
                    {d.rows.map((w) =>
                      editing === w.id ? (
                        <li key={w.id}>
                          <SessionForm
                            initial={{ date: w.date, minutes: w.minutes, text: w.text }}
                            onSave={(v) => saveEdit(w.id, v)}
                            onCancel={() => setEditing(null)}
                            onRemove={() => {
                              setEditing(null);
                              void remove(w.id);
                            }}
                          />
                        </li>
                      ) : (
                        <li key={w.id}>
                          <button
                            type="button"
                            className="flex min-h-11 w-full cursor-pointer items-baseline gap-3 border-0 bg-transparent p-0 py-1.5 text-left text-chalk"
                            onClick={() => setEditing(w.id)}
                            aria-label={`Edit ${sessionText(w.minutes)}${w.text ? `, ${w.text}` : ''}`}
                            data-testid="session-row"
                          >
                            <span className="w-[5.5rem] shrink-0 font-medium">{sessionText(w.minutes)}</span>
                            <span className="min-w-0 flex-1 text-ash">{w.text ?? ''}</span>
                          </button>
                        </li>
                      ),
                    )}
                  </ul>
                </div>
              ))}
            </div>
          ) : !adding ? (
            <p className="m-0 text-ash" data-testid="sessions-empty">
              Tell Claude how long you worked on {p.name} and what got done, or add a session here.
            </p>
          ) : null}
        </Tile>

        {pushes?.length || p.repo ? (
          <Tile title="Pushed code" note={pushes?.length ? `${summarise(pushes, today).week} commits in 7 days` : undefined} data-testid="project-pushes">
            <p className="m-0 text-[13px] text-ash">{`From ${p.repo ?? pushes?.[0]?.repo ?? 'GitHub'}, read once a day. What was built, not hours.`}</p>
            {pushes?.length ? (
              <>
                <ul className="m-0 flex list-none flex-col p-0">
                  {(allPushes ? pushes : pushes.slice(0, 7)).map((d) => (
                    <li key={d.id} className="flex flex-col gap-0.5 border-t border-line py-2 first:border-t-0" data-testid="push-day">
                      <span className="flex items-baseline justify-between gap-3">
                        <span className="text-[13px] text-ash">{dayLabel(d.date, today)}</span>
                        <span className="text-[13px] text-ash">{`${d.commits} ${d.commits === 1 ? 'commit' : 'commits'}`}</span>
                      </span>
                      {d.text ? <span className="break-words">{d.text}</span> : null}
                    </li>
                  ))}
                </ul>
                {pushes.length > 7 ? (
                  <Button variant="text" type="button" className="min-h-11 self-start" onClick={() => setAllPushes((v) => !v)} data-testid="pushes-all" aria-expanded={allPushes}>
                    {allPushes ? 'Only the last 7' : `All ${pushes.length} days`}
                  </Button>
                ) : null}
              </>
            ) : (
              <p className="m-0 text-ash">Nothing has come in yet. It arrives the next time Chronicle is open after the daily read.</p>
            )}
          </Tile>
        ) : null}
      </div>
    </Page>
  );
}
