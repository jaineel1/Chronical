import { useEffect, useState } from 'react';
import { Navigate } from 'react-router';
import { Page } from '@/app/Shell';
import { useShellBar } from '@/app/shellContext';
import { useProfile } from '@/data/hooks';
import { profileRepo } from '@/data/repo';
import type { Settings } from '@/data/types';
import { TileTitle, plural } from '@/features/console/bits';
import { getMcp, isHosted, type HostMcp } from '@/lib/claude/host';
import { DEFAULT_ROLLOVER_HOUR, todayKey } from '@/lib/dates';
import { clockTime } from '@/lib/game/calendar';
import { Button, Check, FIELD_CLASS } from '@/ui/primitives';
import { markAllowed, passNow } from './loop';
import { ALERT_CHOICES, alertOf, codeOf, problemLine, whatOf, type CalendarSettings, type MirrorWhat } from './mirror';
import { useLinksFrom } from './queries';
import { CalendarCallError, chooseCalendar, listCalendars, removeFuture, type CalendarInfo } from './runMirror';
import { useMirrorStatus } from './status';

export const OFF_TEXT = [
  'Chronicle puts your plan blocks, timed dates and routine windows for today and tomorrow on your Google Calendar, and keeps them in step as they change.',
  'Each one gets a reminder, so your phone alerts you before it starts.',
] as const;

export const ALERT_NOTE =
  "Alerts come from Google Calendar's own notifications on your phone: keep them on in its settings. A wake-up alarm in the Clock app is something to ask Claude for in a chat on the phone.";

const WHAT_LABEL: [keyof MirrorWhat, string][] = [
  ['plan', "Claude's plan, today and tomorrow"],
  ['dated', 'Dates coming up, the next 14 days'],
  ['routines', 'Routine windows, today and tomorrow'],
  ['classes', 'Timetable classes, today and tomorrow'],
];

function useMcp(): HostMcp | null | undefined {
  const [mcp, setMcp] = useState<HostMcp | null | undefined>(undefined);
  useEffect(() => {
    let on = true;
    void getMcp().then((m) => on && setMcp(m));
    return () => {
      on = false;
    };
  }, []);
  return mcp;
}

async function changeCalendar(change: (cal: CalendarSettings) => Partial<CalendarSettings>): Promise<void> {
  await profileRepo.updateSettingsWith((s: Settings) => {
    const cal: CalendarSettings = s.calendar ?? { on: false };
    return { calendar: { ...cal, ...change(cal) } };
  });
}

function sentLine(at: number | undefined): string {
  if (!at) return 'Nothing sent from this device yet.';
  const d = new Date(at);
  const today = new Date().toDateString() === d.toDateString();
  return `Last sent ${today ? 'today' : d.toDateString().slice(0, 10)} at ${clockTime(d)}`;
}

/** `/calendar`: send the schedule to his Google Calendar, with phone alerts. The claude.ai build only. */
export function CalendarScreen() {
  const hosted = isHosted();
  useShellBar('Google Calendar', 'phone alerts');
  const mcp = useMcp();
  const profile = useProfile();
  const status = useMirrorStatus();
  const cal = profile?.settings.calendar;
  const today = profile ? todayKey(profile.settings.rolloverHour ?? DEFAULT_ROLLOVER_HOUR) : undefined;
  const links = useLinksFrom(today);
  const [busy, setBusy] = useState(false);
  const [clickError, setClickError] = useState<string | null>(null);
  const [calendars, setCalendars] = useState<CalendarInfo[] | null>(null);
  const [offing, setOffing] = useState(false);
  const [removeToo, setRemoveToo] = useState(false);
  const [note, setNote] = useState<string | null>(null);

  if (!hosted) return <Navigate to="/more" replace />;

  const error = clickError ?? status.error ?? null;

  const turnOn = async () => {
    if (!mcp || busy) return;
    setBusy(true);
    setClickError(null);
    setNote(null);
    try {
      // His click makes the first call: Claude asks him once for the connector here.
      const list = await listCalendars(mcp);
      markAllowed();
      const chosen = chooseCalendar(list);
      await changeCalendar(() => ({ on: true, calendarId: chosen?.id, calendarName: chosen?.summary }));
      await passNow(mcp, { byClick: true });
    } catch (e) {
      setClickError(e instanceof CalendarCallError ? e.code : codeOf(e));
    } finally {
      setBusy(false);
    }
  };

  const sendNow = async () => {
    if (!mcp || busy) return;
    setBusy(true);
    setClickError(null);
    setNote(null);
    try {
      await passNow(mcp, { byClick: true });
    } finally {
      setBusy(false);
    }
  };

  const loadCalendars = async () => {
    if (!mcp || busy) return;
    setBusy(true);
    setClickError(null);
    try {
      setCalendars(await listCalendars(mcp));
      markAllowed();
    } catch (e) {
      setClickError(e instanceof CalendarCallError ? e.code : codeOf(e));
    } finally {
      setBusy(false);
    }
  };

  const turnOff = async () => {
    if (busy) return;
    setBusy(true);
    setClickError(null);
    try {
      await changeCalendar(() => ({ on: false }));
      if (removeToo && mcp && profile) {
        const n = await removeFuture(mcp, cal?.calendarId || undefined, profile.settings.rolloverHour ?? DEFAULT_ROLLOVER_HOUR);
        setNote(`Turned off. ${plural(n, 'event')} still to come removed; what has passed stays.`);
      } else setNote('Turned off. What is on your calendar stays there.');
      setOffing(false);
      setRemoveToo(false);
    } catch (e) {
      setClickError(e instanceof CalendarCallError ? e.code : codeOf(e));
      setNote('Turned off, but removing stopped part way. Press it again to remove the rest.');
    } finally {
      setBusy(false);
    }
  };

  if (mcp === undefined || profile === undefined) {
    return (
      <Page>
        <p className="m-0 text-ash" data-testid="calendar-page">
          Looking for your connectors.
        </p>
      </Page>
    );
  }

  if (mcp === null) {
    return (
      <Page>
        <section className="tile flex flex-col gap-2 p-4 lg:p-5" data-testid="calendar-page">
          <TileTitle>Google Calendar</TileTitle>
          <p className="m-0 text-ash" data-testid="calendar-no-mcp">
            This view cannot reach your connectors. Open Chronicle in Claude on the web or in the app to send your schedule to Google Calendar.
          </p>
        </section>
      </Page>
    );
  }

  const problem = error ? (
    <p className="m-0 rounded-inner bg-slate-2 px-4 py-3 text-chalk" role="status" data-testid="calendar-problem" data-code={error}>
      {problemLine(error)}
    </p>
  ) : null;

  if (!cal?.on) {
    return (
      <Page>
        <section className="tile flex flex-col gap-3 p-4 lg:p-5" aria-label="Send your schedule" data-testid="calendar-page">
          <TileTitle>Your day on your phone</TileTitle>
          {OFF_TEXT.map((t) => (
            <p key={t} className="m-0 text-ash">
              {t}
            </p>
          ))}
          {problem}
          {note ? (
            <p className="m-0 text-[13px] text-ash" role="status" data-testid="calendar-note">
              {note}
            </p>
          ) : null}
          <span>
            <Button type="button" onClick={() => void turnOn()} disabled={busy} data-testid="calendar-on">
              {busy ? 'Sending' : 'Send my schedule to Google Calendar'}
            </Button>
          </span>
        </section>
        <AlertNote />
      </Page>
    );
  }

  const what = whatOf(cal);
  const alert = alertOf(cal);
  const kept = (links ?? []).filter((l) => l.eventId).length;
  const counts = status.last;

  return (
    <Page>
      <section className="tile flex flex-col gap-3 p-4 lg:p-5" aria-label="Sending" data-testid="calendar-page">
        <TileTitle note={status.running ? 'sending now' : undefined}>Sending to Google Calendar</TileTitle>
        <p className="m-0" data-testid="calendar-where">
          To {cal.calendarName ? `"${cal.calendarName}"` : 'your main calendar'}.{' '}
          {calendars ? null : (
            <Button type="button" variant="text" onClick={() => void loadCalendars()} disabled={busy} data-testid="calendar-change">
              Change
            </Button>
          )}
        </p>
        {calendars ? (
          <label className="flex flex-col gap-1.5">
            <span className="text-[13px] text-ash">Calendar</span>
            <select
              className={`${FIELD_CLASS} cursor-pointer`}
              value={cal.calendarId ?? ''}
              data-testid="calendar-pick"
              onChange={(e) => {
                const c = calendars.find((x) => x.id === e.target.value);
                if (c) void changeCalendar(() => ({ calendarId: c.id, calendarName: c.summary }));
                setCalendars(null);
              }}
            >
              {cal.calendarId && !calendars.some((c) => c.id === cal.calendarId) ? <option value={cal.calendarId}>{cal.calendarName ?? cal.calendarId}</option> : null}
              {calendars.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.summary}
                  {c.main ? ' (main)' : ''}
                </option>
              ))}
            </select>
          </label>
        ) : null}
        {status.waiting ? (
          <p className="m-0 text-ash" data-testid="calendar-waiting">
            Press Send now: Claude asks once before Chronicle writes to your calendar on this page.
          </p>
        ) : null}
        {problem}
        <p className="m-0 text-ash" data-testid="calendar-last">
          {sentLine(status.lastAt)}
          {counts && status.lastAt ? `: ${counts.created} new, ${counts.updated} changed, ${counts.deleted} removed.` : ''} {plural(kept, 'event')} from today on.
        </p>
        <span className="flex flex-wrap items-center gap-3">
          <Button type="button" onClick={() => void sendNow()} disabled={busy || status.running} data-testid="calendar-send">
            Send now
          </Button>
        </span>
      </section>

      <section className="tile flex flex-col gap-1 p-4 lg:p-5" aria-label="What goes" data-testid="calendar-what">
        <TileTitle>What goes</TileTitle>
        {WHAT_LABEL.map(([k, label]) => (
          <label key={k} className="flex min-h-11 cursor-pointer items-center gap-3 border-t border-line first:border-t-0">
            <Check checked={what[k]} onChange={(e) => {
                const on = e.target.checked;
                void changeCalendar((c) => ({ what: { ...whatOf(c), [k]: on } }));
              }} data-testid={`calendar-what-${k}`} />
            <span>{label}</span>
          </label>
        ))}
        <label className="mt-2 flex flex-col gap-1.5">
          <span className="text-[13px] text-ash">Alert me before</span>
          <select
            className={`${FIELD_CLASS} cursor-pointer`}
            value={alert}
            data-testid="calendar-alert"
            onChange={(e) => {
              const n = Number(e.target.value);
              void changeCalendar(() => ({ alertMin: n }));
            }}
          >
            {ALERT_CHOICES.map((n) => (
              <option key={n} value={n}>
                {n === 0 ? 'At the start' : `${n} minutes before`}
              </option>
            ))}
          </select>
        </label>
        <p className="m-0 text-[13px] text-ash">Dates with no time go in as all-day, with your calendar's own reminder.</p>
      </section>

      <AlertNote />

      <section className="tile flex flex-col gap-3 p-4 lg:p-5" aria-label="Turn off" data-testid="calendar-off-tile">
        {offing ? (
          <>
            <TileTitle>Stop sending?</TileTitle>
            <label className="flex min-h-11 cursor-pointer items-center gap-3">
              <Check checked={removeToo} onChange={(e) => setRemoveToo(e.target.checked)} data-testid="calendar-remove" />
              <span>Also remove what Chronicle put there (only what is still to come)</span>
            </label>
            <span className="flex flex-wrap items-center gap-3">
              <Button type="button" variant="outline" onClick={() => void turnOff()} disabled={busy} data-testid="calendar-off-confirm">
                Turn off
              </Button>
              <Button type="button" variant="text" onClick={() => setOffing(false)}>
                Keep it on
              </Button>
            </span>
          </>
        ) : (
          <span>
            <Button type="button" variant="outline" onClick={() => setOffing(true)} data-testid="calendar-off">
              Turn off
            </Button>
          </span>
        )}
      </section>
    </Page>
  );
}

function AlertNote() {
  return (
    <section className="tile flex flex-col gap-2 p-4 lg:p-5" aria-label="About alerts" data-testid="calendar-alerts">
      <TileTitle>About alerts</TileTitle>
      <p className="m-0 text-ash">{ALERT_NOTE}</p>
    </section>
  );
}
