import { useState, type FormEvent, type ReactNode } from 'react';
import { Link } from 'react-router';
import { Page } from '@/app/Shell';
import { useShellBar } from '@/app/shellContext';
import { TileTitle } from '@/features/console/bits';
import { CHRONICLE_ARTIFACT_URL } from '@/features/more/siri';
import { isHosted } from '@/lib/claude/host';
import { copyText, readClipboard } from '@/lib/clipboard';
import { daysBetween, formatShortDate, weekdayOf } from '@/lib/dates';
import { Button } from '@/ui/primitives';
import { applyHealthLine, type HealthApplied } from './apply';
import { HEALTH_TEMPLATE, healthKeyInfo, type HealthKey } from './line';
import { useHealthDays, useHealthToday } from './queries';

const WEEKDAY = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

function dayText(key: string, today: string): string {
  const ago = daysBetween(key, today);
  if (ago === 0) return 'Today';
  if (ago === 1) return 'Yesterday';
  return `${WEEKDAY[weekdayOf(key)] ?? ''} ${formatShortDate(key)}`;
}

function valueText(key: HealthKey, value: number): string {
  const info = healthKeyInfo(key);
  const n = key === 'steps' ? value.toLocaleString('en-US') : String(value);
  return key === 'steps' ? `${n} steps` : `${info.label} ${n} ${info.unit}`;
}

/** What each "Find Health Samples" step reads, and how its numbers are added up. */
export const HEALTH_FINDS: readonly { what: string; how: string }[] = [
  { what: 'Steps', how: 'Start Date is today, then the Sum' },
  { what: 'Sleep Analysis', how: 'Start Date is in the last 1 day (sleep starts before midnight), then the total time asleep in hours' },
  { what: 'Weight', how: 'sorted Latest First, Limit 1, in kg' },
  { what: 'Active Energy', how: 'Start Date is today, then the Sum, in kcal' },
  { what: 'Resting Heart Rate', how: 'sorted Latest First, Limit 1' },
  { what: 'Workouts', how: 'Start Date is today, then the total duration in minutes' },
  { what: 'Walking + Running Distance', how: 'Start Date is today, then the Sum, in km' },
];

/** The honest line under the steps. */
export const HEALTH_CAVEAT =
  'Shortcuts names its actions a little differently between iOS versions ("Find Health Samples", "Calculate Statistics"), so look for the nearest match. A number with no sample today can stay empty: it is skipped.';

/** The note on the second route. */
export const HEALTH_ROUTE_TWO_CAVEAT = "This needs the Claude app's Ask Claude action in Shortcuts to reach Chronicle's store. It is not verified; if Claude says it cannot, use the first way.";

/**
 * /health: Apple Health into Chronicle. What arrived in the last 7 days, a box to paste the Shortcut's
 * line into, and how to build the Shortcut once. Works in every build; no model call.
 */
export function HealthScreen() {
  useShellBar('Apple Health', 'once a day from the iPhone');
  const today = useHealthToday();
  const days = useHealthDays(today);
  const hosted = isHosted();
  const [text, setText] = useState('');
  const [result, setResult] = useState<HealthApplied | null | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState<boolean | null>(null);
  const [linkCopied, setLinkCopied] = useState<boolean | null>(null);

  async function file(e?: FormEvent) {
    e?.preventDefault();
    if (!text.trim() || busy) return;
    setBusy(true);
    try {
      const r = await applyHealthLine(text);
      setResult(r);
      if (r?.ok) setText('');
    } finally {
      setBusy(false);
    }
  }

  async function paste() {
    const clip = await readClipboard();
    if (clip) setText(clip.trim());
  }

  return (
    <Page>
      <section className="tile flex flex-col gap-2 p-4 lg:p-5" aria-label="What arrived" data-testid="health-days">
        <TileTitle note="last 7 days">What arrived</TileTitle>
        {days === undefined ? null : days.length === 0 ? (
          <p className="m-0 text-ash" data-testid="health-empty">
            Set up the shortcut below, or paste today's line, and your steps and sleep show here.
          </p>
        ) : (
          <ul className="m-0 flex list-none flex-col p-0">
            {days.map((d) => {
              const any = d.values.some((v) => v.fromHealth);
              return (
                <li key={d.date} className="flex flex-col gap-1 border-t border-line py-3 first:border-t-0 first:pt-1" data-testid="health-day" data-date={d.date}>
                  <span className="flex items-baseline justify-between gap-3">
                    <span className="font-medium">{dayText(d.date, today)}</span>
                    <span className="text-[13px] text-ash">{any ? 'from Health' : 'typed by you'}</span>
                  </span>
                  <span className="flex flex-wrap gap-x-3 gap-y-1 text-[15px]">
                    {d.values.map((v) => (
                      <span key={v.key} className={v.fromHealth ? 'text-chalk' : 'text-ash'} data-testid={`health-v-${v.key}`}>
                        {valueText(v.key, v.value)}
                        {any && !v.fromHealth ? ' (yours)' : ''}
                      </span>
                    ))}
                  </span>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <form className="tile flex flex-col gap-3 p-4 lg:p-5" aria-label="Paste a line" data-testid="health-paste" onSubmit={(e) => void file(e)}>
        <TileTitle>Paste the line</TileTitle>
        <label className="flex flex-col gap-1.5">
          <span className="text-[13px] text-ash">The line from the shortcut</span>
          <textarea
            className="field min-h-11 w-full resize-y rounded-inner border-0 bg-slate-2 px-3.5 py-3 text-[15px] leading-snug text-chalk outline-none"
            rows={2}
            value={text}
            placeholder="health steps=11352 sleep=6.5"
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                void file();
              }
            }}
            data-testid="health-input"
          />
        </label>
        <span className="flex flex-wrap items-center gap-3">
          <Button type="submit" disabled={!text.trim() || busy} data-testid="health-file">
            File it
          </Button>
          <Button type="button" variant="outline" onClick={() => void paste()}>
            Paste
          </Button>
        </span>
        {result === undefined ? null : result === null ? (
          <p className="m-0 text-[13px] text-ash" role="status" data-testid="health-not-line">
            That is not a Health line. It starts with health, then pairs like steps=11352.
          </p>
        ) : (
          <div className="flex flex-col gap-1 text-[13px]" role="status" data-testid="health-result">
            {result.kept.length ? (
              <p className="m-0" data-testid="health-kept">
                Kept{result.date ? ` for ${dayText(result.date, today).toLowerCase()}` : ''}: {result.kept.join(', ')}.
                {result.changed === 0 ? ' Nothing new: it was already in.' : ''}
              </p>
            ) : null}
            {result.refused.length ? (
              <p className="m-0 text-ash" data-testid="health-refused">
                Not kept: {result.refused.join('; ')}.
              </p>
            ) : null}
            {result.ignored.length ? <p className="m-0 text-ash">Not read: {result.ignored.join(', ')}.</p> : null}
          </div>
        )}
      </form>

      <section className="tile flex flex-col gap-3 p-4 lg:p-5" aria-label="Set it up once" data-testid="health-steps">
        <TileTitle note="on the iPhone">Set it up once</TileTitle>
        <ol className="m-0 flex list-none flex-col p-0">
          <Step n={1}>Open Shortcuts and make a new shortcut named Health to Chronicle.</Step>
          <Step n={2}>
            For each number, add "Find Health Samples" with the type below, and add up what it finds (with "Calculate Statistics", or the option on the find step itself):
            <ul className="m-0 mt-2 flex flex-col gap-1 pl-4 text-ash">
              {HEALTH_FINDS.map((f) => (
                <li key={f.what}>
                  <span className="text-chalk">{f.what}</span>: {f.how}
                </li>
              ))}
            </ul>
          </Step>
          <Step n={3}>Add "Text" with the line below, and put each number's variable in place of its brackets.</Step>
          <Step n={4}>
            Then one of two ways in. First way: add "Copy to Clipboard", then "Open URLs" with Chronicle's address; when it opens, come here, tap Paste, then File it.
            {hosted ? (
              <>
                {' '}
                Second way: add "Ask Claude" with the text from <Link className="link" to="/siri">Talk from anywhere</Link> and the Text variable after it; Claude puts the line in Chronicle's inbox.
              </>
            ) : null}
          </Step>
          <Step n={5}>In the Automation tab: New, Time of Day, 21:30, Daily, Run Immediately, and pick this shortcut.</Step>
        </ol>
        <p className="m-0 text-[13px] text-ash" data-testid="health-caveat">
          {HEALTH_CAVEAT}
        </p>
        {hosted ? <p className="m-0 text-[13px] text-ash">{HEALTH_ROUTE_TWO_CAVEAT}</p> : null}
      </section>

      <section className="tile flex flex-col gap-3 p-4 lg:p-5" aria-label="The line" data-testid="health-template">
        <TileTitle note="units fixed">The line</TileTitle>
        <p className="m-0 select-all break-words rounded-inner bg-coal px-4 py-3 text-[13px] leading-relaxed text-chalk">{HEALTH_TEMPLATE}</p>
        <p className="m-0 text-[13px] text-ash">Steps, sleep in hours, weight in kg, active energy in kcal, resting heart rate in bpm, workout minutes, distance in km. A date like 2026-11-30 after health files it on that day, up to 7 days back.</p>
        <span className="flex flex-wrap items-center gap-3">
          <Button type="button" variant="outline" onClick={() => void copyText(HEALTH_TEMPLATE).then(setCopied)} data-testid="health-copy">
            Copy the line
          </Button>
          {copied === null ? null : (
            <span className="text-[13px] text-ash" role="status">
              {copied ? 'Copied. Paste it into the Text step.' : 'Copying did not work here. Press and hold the line to copy it.'}
            </span>
          )}
        </span>
        <p className="m-0 select-all break-all rounded-inner bg-coal px-4 py-3 text-[13px] leading-relaxed text-chalk" data-testid="health-link">
          {CHRONICLE_ARTIFACT_URL}
        </p>
        <span className="flex flex-wrap items-center gap-3">
          <Button type="button" variant="outline" onClick={() => void copyText(CHRONICLE_ARTIFACT_URL).then(setLinkCopied)}>
            Copy Chronicle's address
          </Button>
          {linkCopied === null ? null : (
            <span className="text-[13px] text-ash" role="status">
              {linkCopied ? 'Copied. Paste it into the Open URLs step.' : 'Copying did not work here. Press and hold the address to copy it.'}
            </span>
          )}
        </span>
      </section>
    </Page>
  );
}

function Step({ n, children }: { n: number; children: ReactNode }) {
  return (
    <li className="flex gap-3 border-t border-line py-3 first:border-t-0 first:pt-1">
      <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-slate-2 text-[13px] tabular-nums" aria-hidden="true">
        {n}
      </span>
      <span className="min-w-0 pt-0.5">
        <span className="sr-only">Step {n}: </span>
        {children}
      </span>
    </li>
  );
}
