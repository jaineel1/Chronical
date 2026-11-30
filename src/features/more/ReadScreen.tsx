import { useState } from 'react';
import { Page } from '@/app/Shell';
import { useShellBar } from '@/app/shellContext';
import { useProfile } from '@/data/hooks';
import { KnowsDetail } from '@/features/console/ui/KnowsTile';
import { useVoiceSession } from '@/features/console/sessionContext';
import { copyText } from '@/lib/clipboard';
import { DEFAULT_ROLLOVER_HOUR, formatShortDate, todayKey } from '@/lib/dates';
import { hasGuide } from '@/lib/game/guide';

/**
 * /read: Claude's read of his life as a screen (what the home's sheet showed): the overall read, each
 * area, the picks, and what the mind web holds. "Ask for my read" opens the talk at home with the line
 * sent; where Claude is not on the page it copies the line to paste into Claude.
 */
export function ReadScreen() {
  const profile = useProfile();
  const session = useVoiceSession();
  const [copied, setCopied] = useState(false);
  const guide = profile?.guide;
  useShellBar("Claude's read", hasGuide(guide) ? `written ${formatShortDate(todayKey(0, new Date(guide.at)))}` : undefined);
  if (!profile) return <Page>{null}</Page>;
  const date = todayKey(profile.settings.rolloverHour ?? DEFAULT_ROLLOVER_HOUR);

  function talk(line: string) {
    if (session) {
      // The conversation opens here, so he reads the answer without leaving the read.
      session.ask(line);
      return;
    }
    void copyText(line).then(setCopied);
  }

  return (
    <Page>
      <div data-testid="read-screen">
        <KnowsDetail date={date} profile={profile} onTalk={talk} />
      </div>
      {copied ? (
        <p className="m-0 text-[13px] text-ash" role="status">
          Copied the line. Say it to Claude in the claude.ai build of Chronicle, where Claude writes this read.
        </p>
      ) : null}
    </Page>
  );
}
