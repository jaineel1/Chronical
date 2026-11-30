import { useEffect, useRef, useState } from 'react';
import { Navigate } from 'react-router';
import { Page } from '@/app/Shell';
import { useShellBar } from '@/app/shellContext';
import { TileTitle } from '@/features/console/bits';
import { isHosted } from '@/lib/claude/host';
import { recognitionCtor } from '@/lib/claude/browserDictation';
import { useHostDictationHub, useTtsHub } from '@/lib/claude/useHost';
import { copyText } from '@/lib/clipboard';
import { Button } from '@/ui/primitives';
import { VOICE_CHECK_START, voiceCheckDone, voiceCheckRows, voiceCheckText, voiceCheckVerdict, type VoiceCheckResult } from './VoiceCheckRows';
import { runVoiceCheck, type CheckSynth, type CheckUtterance } from './VoiceCheckRun';

export const VOICE_CHECK_HINT =
  'This opens the microphone for at most 1.5 seconds, only because you tapped, and says two short lines aloud. No call to Claude.';

function speech(): { synth: CheckSynth | null; utter: ((text: string) => CheckUtterance) | null } {
  const w = window as Window & { SpeechSynthesisUtterance?: new (text: string) => SpeechSynthesisUtterance };
  const synth = w.speechSynthesis as unknown as CheckSynth | undefined;
  const Utterance = w.SpeechSynthesisUtterance;
  return synth && Utterance ? { synth, utter: (text) => new Utterance(text) as unknown as CheckUtterance } : { synth: null, utter: null };
}

/**
 * /voicecheck: "Voice check". One tap tries each path of the microphone and the voice in this view and
 * shows what happened, so he can paste it to us. The claude.ai build only; no model call.
 */
export function VoiceCheckScreen() {
  const hosted = isHosted();
  useShellBar('Voice check', 'microphone and voice here');
  const dictation = useHostDictationHub();
  const tts = useTtsHub();
  const field = useRef<HTMLTextAreaElement>(null);
  const [result, setResult] = useState<VoiceCheckResult | null>(null);
  const [running, setRunning] = useState(false);
  const [copied, setCopied] = useState<boolean | null>(null);
  const live = useRef(true);
  useEffect(
    () => () => {
      live.current = false;
    },
    [],
  );

  if (!hosted) return <Navigate to="/more" replace />;

  function run() {
    if (running) return;
    setCopied(null);
    setRunning(true);
    const { synth, utter } = speech();
    const Rec = recognitionCtor();
    // Straight from the tap: the focus, the microphone and the voice's unlock happen before any await.
    void runVoiceCheck({
      ua: navigator.userAgent,
      dictation,
      recognition: Rec ? () => new Rec() : null,
      tts,
      synth,
      utter,
      field: field.current,
      activeElement: () => document.activeElement,
      now: () => performance.now(),
      update: (r) => live.current && setResult(r),
    }).finally(() => live.current && setRunning(false));
  }

  const shown = result ?? VOICE_CHECK_START(navigator.userAgent);
  const rows = voiceCheckRows(shown);
  const verdict = voiceCheckVerdict(shown);

  return (
    <Page>
      <section className="tile flex flex-col gap-3 p-4 lg:p-5" aria-label="Voice check" data-testid="voicecheck">
        <TileTitle>What works here</TileTitle>
        <p className="m-0 text-ash">When the mic or the voice does nothing, run this and copy the result to us.</p>
        <div className="flex flex-wrap gap-3">
          <Button onClick={run} disabled={running} data-testid="voicecheck-run">
            {running ? 'Checking' : 'Run the check'}
          </Button>
          {result && voiceCheckDone(result) ? (
            <Button variant="outline" onClick={() => void copyText(voiceCheckText(result)).then(setCopied)} data-testid="voicecheck-copy">
              Copy result
            </Button>
          ) : null}
        </div>
        <p className="m-0 text-[13px] text-ash">{VOICE_CHECK_HINT}</p>
        <label className="flex flex-col gap-1 text-[13px] text-ash">
          The text box the check focuses
          <textarea
            ref={field}
            rows={1}
            className="field min-h-11 resize-none text-[16px]"
            placeholder="The check focuses this"
            data-testid="voicecheck-field"
          />
        </label>
        {copied !== null ? (
          <p className="m-0 text-[13px] text-ash" role="status">
            {copied ? 'Copied.' : 'Could not copy here.'}
          </p>
        ) : null}
      </section>

      <section className="tile flex flex-col p-4 lg:p-5" aria-label="Results" data-testid="voicecheck-rows">
        <ul className="m-0 flex list-none flex-col p-0">
          {rows.map((row) => (
            <li key={row.label} className="flex flex-col gap-0.5 border-t border-line py-2.5 first:border-t-0 first:pt-0" data-testid="voicecheck-row">
              <span className="text-[13px] text-ash">{row.label}</span>
              <span className={row.ok === false ? 'text-bad' : 'text-chalk'}>
                {row.ok === true ? 'Works. ' : row.ok === false ? 'No. ' : ''}
                {row.value}
              </span>
            </li>
          ))}
        </ul>
        {verdict ? (
          <p className="m-0 border-t border-line pt-3 text-chalk" data-testid="voicecheck-verdict">
            {verdict}
          </p>
        ) : null}
      </section>
    </Page>
  );
}
