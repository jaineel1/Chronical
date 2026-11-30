import { useEffect, useRef, useState } from 'react';
import { Navigate } from 'react-router';
import { Page } from '@/app/Shell';
import { useShellBar } from '@/app/shellContext';
import { useProfile } from '@/data/hooks';
import { TileTitle } from '@/features/console/bits';
import { isHosted } from '@/lib/claude/host';
import { useSamplerStatus } from '@/lib/claude/useHost';
import { copyText } from '@/lib/clipboard';
import { DEFAULT_ROLLOVER_HOUR, todayKey } from '@/lib/dates';
import { Button } from '@/ui/primitives';
import { SPEED_LINES, SPEED_PACES, paceLabel, readSpeedPrompt, runSpeedCheck, speedResultsText, type SpeedRun } from './speedCheck';

export const SPEED_CHECK_NOTE = 'This asks Claude nine short questions and uses a little of your plan.';

function ms(n: number | undefined): string {
  return n === undefined ? '-' : n >= 1000 ? `${(n / 1000).toFixed(1)} s` : `${n} ms`;
}

/**
 * /speed: "Speed check". One button runs the three canned lines at each pace against the real prompt and
 * the real tool schemas (stubs that write nothing), and shows what each run cost in time. Nothing is saved.
 * The claude.ai build only; no call until Run is pressed.
 */
export function SpeedScreen() {
  const hosted = isHosted();
  useShellBar('Speed check', 'nine short questions');
  const profile = useProfile();
  const { ready, sampler } = useSamplerStatus();
  const [runs, setRuns] = useState<SpeedRun[]>([]);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string>();
  const [copied, setCopied] = useState<boolean | null>(null);
  const stopper = useRef<AbortController | null>(null);

  useEffect(() => () => stopper.current?.abort(), []);

  if (!hosted) return <Navigate to="/more" replace />;

  async function run() {
    if (!sampler || running) return;
    const controller = new AbortController();
    stopper.current = controller;
    setRuns([]);
    setError(undefined);
    setCopied(null);
    setRunning(true);
    try {
      const date = todayKey(profile?.settings.rolloverHour ?? DEFAULT_ROLLOVER_HOUR);
      const prompt = await readSpeedPrompt(date, new Date());
      await runSpeedCheck(sampler, prompt, (r) => !controller.signal.aborted && setRuns((prev) => [...prev, r]), { signal: controller.signal });
    } catch (e) {
      setError(e instanceof Error ? e.message : 'The check could not run.');
    } finally {
      if (stopper.current === controller) stopper.current = null;
      setRunning(false);
    }
  }

  function stop() {
    stopper.current?.abort();
  }

  const total = SPEED_LINES.length * SPEED_PACES.length;

  return (
    <Page wide>
      <section className="tile flex flex-col gap-3 p-4 lg:p-5" aria-label="Run the check" data-testid="speed-run">
        <TileTitle note={running ? `${runs.length} of ${total}` : runs.length ? `${runs.length} of ${total}` : undefined}>How fast Claude answers here</TileTitle>
        <p className="m-0 text-ash">{SPEED_CHECK_NOTE} Nothing is saved to the talk or the game.</p>
        <ul className="m-0 flex list-none flex-col gap-1 p-0 text-[13px] text-ash">
          {SPEED_LINES.map((l) => (
            <li key={l}>"{l}"</li>
          ))}
        </ul>
        <div className="flex flex-wrap gap-3">
          <Button onClick={() => void run()} disabled={!sampler || running} data-testid="speed-start">
            {running ? 'Running' : 'Run'}
          </Button>
          {running ? (
            <Button variant="outline" onClick={stop} data-testid="speed-stop">
              Stop
            </Button>
          ) : null}
          {runs.length && !running ? (
            <Button variant="outline" onClick={() => void copyText(speedResultsText(runs)).then(setCopied)} data-testid="speed-copy">
              Copy results
            </Button>
          ) : null}
        </div>
        {!sampler && ready ? <p className="m-0 text-[13px] text-ash">Claude is not on this page, so there is nothing to time.</p> : null}
        {error ? (
          <p className="m-0 text-[13px] text-bad" role="alert">
            {error}
          </p>
        ) : null}
        {copied !== null ? (
          <p className="m-0 text-[13px] text-ash" role="status">
            {copied ? 'Copied.' : 'Could not copy here.'}
          </p>
        ) : null}
      </section>

      {SPEED_LINES.map((line) => {
        const mine = runs.filter((r) => r.line === line);
        if (!mine.length) return null;
        return (
          <section key={line} className="tile flex flex-col gap-2 p-4 lg:p-5" aria-label={line} data-testid="speed-line">
            <TileTitle>"{line}"</TileTitle>
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-[13px] tabular-nums">
                <thead className="text-ash">
                  <tr>
                    <th className="py-1.5 pr-3 font-normal">Pace</th>
                    <th className="py-1.5 pr-3 font-normal">Answered by</th>
                    <th className="py-1.5 pr-3 font-normal">Prompt chars</th>
                    <th className="py-1.5 pr-3 font-normal">First text</th>
                    <th className="py-1.5 pr-3 font-normal">Total</th>
                    <th className="py-1.5 pr-3 font-normal">Rounds</th>
                  </tr>
                </thead>
                <tbody>
                  {mine.map((r) => (
                    <tr key={r.pace} className="border-t border-line align-top" data-testid="speed-row">
                      <td className="py-1.5 pr-3 text-chalk">{paceLabel(r.pace)}</td>
                      <td className="py-1.5 pr-3">{r.tier}</td>
                      <td className="py-1.5 pr-3">{(r.promptChars / 1000).toFixed(1)}k</td>
                      <td className="py-1.5 pr-3">{ms(r.firstMs)}</td>
                      <td className="py-1.5 pr-3 text-chalk">{ms(r.totalMs)}</td>
                      <td className="py-1.5 pr-3">{r.rounds}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <ul className="m-0 flex list-none flex-col p-0">
              {mine.map((r) => (
                <li key={r.pace} className="flex flex-col gap-1 border-t border-line py-2.5 text-[13px]">
                  <span className="text-ash">{paceLabel(r.pace)}</span>
                  {r.tools.length ? (
                    <span className="whitespace-pre-wrap break-all text-[12px] text-ash">
                      {r.tools.map((t) => `${t.name} ${t.input}`).join('\n')}
                    </span>
                  ) : (
                    <span className="text-ash">No tools called.</span>
                  )}
                  {r.error ? <span className="text-bad">Failed: {r.error}</span> : null}
                  {r.reply ? <span className="whitespace-pre-wrap text-chalk">{r.reply}</span> : null}
                </li>
              ))}
            </ul>
          </section>
        );
      })}
    </Page>
  );
}
