import { useEffect, useState } from 'react';
import { Navigate } from 'react-router';
import { Page } from '@/app/Shell';
import { useShellBar } from '@/app/shellContext';
import { TileTitle } from '@/features/console/bits';
import { getHostUserId, isHosted } from '@/lib/claude/host';
import { copyText } from '@/lib/clipboard';
import { Button } from '@/ui/primitives';
import { CHRONICLE_ARTIFACT_URL, siriShortcutText } from './siri';

/** The honest line under the text. */
export const SIRI_CAVEAT =
  "This needs the Claude app's Siri chats to be able to reach this artifact. If Claude answers that it has no such tools there, paste the same text into a Claude chat, or use the mic on your keyboard inside Chronicle.";

/** Under the steps: Siri may show an answer without reading it. */
export const SIRI_SPEAK = 'If Siri shows the answer without reading it, add "Speak Text" after Ask Claude.';

const STEPS = [
  'Open Shortcuts and make a new shortcut named Chronicle.',
  'Add "Dictate Text".',
  'Add "Ask Claude" and paste the text below as its message, with the Dictated Text variable at the end.',
  'Say "Hey Siri, Chronicle".',
] as const;

/**
 * /siri: how to ask Chronicle about the day, or send it a line, from anywhere: a Siri shortcut, any Claude
 * chat, and a shortcut that opens Chronicle itself. The claude.ai build only; no model call. The text to
 * paste carries the player's id, read from the host; without one, the steps show and the text waits for
 * the Claude account save.
 */
export function SiriScreen() {
  const hosted = isHosted();
  useShellBar('Talk from anywhere', 'with Siri');
  // undefined while asking, null when the host has no player here.
  const [userId, setUserId] = useState<string | null | undefined>(undefined);
  const [copied, setCopied] = useState<boolean | null>(null);
  const [linkCopied, setLinkCopied] = useState<boolean | null>(null);

  useEffect(() => {
    if (!hosted) return;
    let on = true;
    getHostUserId()
      .then((id) => on && setUserId(typeof id === 'string' && id.trim() ? id.trim() : null))
      .catch(() => on && setUserId(null));
    return () => {
      on = false;
    };
  }, [hosted]);

  if (!hosted) return <Navigate to="/more" replace />;
  const text = userId ? siriShortcutText(userId) : null;

  return (
    <Page>
      <section className="tile flex flex-col gap-2 p-4 lg:p-5" aria-label="What it is" data-testid="siri-what">
        <TileTitle>Ask or tell, from anywhere</TileTitle>
        <p className="m-0 font-display text-[22px] font-semibold leading-snug">"Hey Siri, Chronicle"</p>
        <p className="m-0 text-ash">Ask about your day and hear the answer: what is left, what is next, what is late, tomorrow.</p>
        <p className="m-0 text-ash">Or say a line to keep. It is in Chronicle the next time you open it, waiting to be filed.</p>
      </section>

      <section className="tile flex flex-col gap-2 p-4 lg:p-5" aria-label="Set it up" data-testid="siri-steps">
        <TileTitle note="once, on the iPhone">Set it up</TileTitle>
        <ol className="m-0 flex list-none flex-col p-0">
          {STEPS.map((step, i) => (
            <li key={step} className="flex gap-3 border-t border-line py-3 first:border-t-0 first:pt-1">
              <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-slate-2 text-[13px] tabular-nums" aria-hidden="true">
                {i + 1}
              </span>
              <span className="min-w-0 pt-0.5">
                <span className="sr-only">Step {i + 1}: </span>
                {step}
              </span>
            </li>
          ))}
        </ol>
        <p className="m-0 text-[13px] text-ash" data-testid="siri-speak">
          {SIRI_SPEAK}
        </p>
      </section>

      <section className="tile flex flex-col gap-3 p-4 lg:p-5" aria-label="The text to paste" data-testid="siri-text">
        <TileTitle>The text to paste</TileTitle>
        {text ? (
          <>
            <p
              className="m-0 select-all whitespace-pre-wrap break-words rounded-inner bg-coal px-4 py-3 text-[13px] leading-relaxed text-chalk"
              data-testid="siri-paste"
            >
              {text}
            </p>
            <span className="flex flex-wrap items-center gap-3">
              <Button type="button" onClick={() => void copyText(text).then(setCopied)} data-testid="siri-copy">
                Copy
              </Button>
              {copied === null ? null : (
                <span className="text-[13px] text-ash" role="status">
                  {copied ? 'Copied. Paste it into the Ask Claude step.' : 'Copying did not work here. Press and hold the text to copy it.'}
                </span>
              )}
            </span>
          </>
        ) : (
          <p className="m-0 text-ash" data-testid="siri-no-id">
            {userId === undefined ? 'Reading your Claude account.' : 'The text appears here once the Claude account save is on.'}
          </p>
        )}
        <p className="m-0 text-[13px] text-ash" data-testid="siri-caveat">
          {SIRI_CAVEAT}
        </p>
      </section>

      <section className="tile flex flex-col gap-2 p-4 lg:p-5" aria-label="In any Claude chat" data-testid="siri-chat">
        <TileTitle>In any Claude chat</TileTitle>
        <p className="m-0 text-ash">The same text works without Siri. Paste it into a chat in the Claude app, then say or type your line.</p>
      </section>

      <section className="tile flex flex-col gap-3 p-4 lg:p-5" aria-label="Open Chronicle by voice" data-testid="siri-open">
        <TileTitle note="a second shortcut">Open Chronicle by voice</TileTitle>
        <p className="m-0 text-ash">
          Make a shortcut named Open Chronicle with one step, "Open URLs", and this address. Say "Hey Siri, Open Chronicle", or add it to the Home Screen as an icon.
        </p>
        <p className="m-0 select-all break-all rounded-inner bg-coal px-4 py-3 text-[13px] leading-relaxed text-chalk" data-testid="siri-link">
          {CHRONICLE_ARTIFACT_URL}
        </p>
        <span className="flex flex-wrap items-center gap-3">
          <Button type="button" variant="outline" onClick={() => void copyText(CHRONICLE_ARTIFACT_URL).then(setLinkCopied)} data-testid="siri-link-copy">
            Copy address
          </Button>
          {linkCopied === null ? null : (
            <span className="text-[13px] text-ash" role="status">
              {linkCopied ? 'Copied.' : 'Copying did not work here. Press and hold the address to copy it.'}
            </span>
          )}
        </span>
        <p className="m-0 text-[13px] text-ash">It opens in the Claude app, or in Safari if the app does not take the link. Inside, tap the mic and talk.</p>
      </section>
    </Page>
  );
}
