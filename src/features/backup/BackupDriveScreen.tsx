import { useEffect, useState } from 'react';
import { Navigate } from 'react-router';
import { Page } from '@/app/Shell';
import { useShellBar } from '@/app/shellContext';
import { useProfile } from '@/data/hooks';
import { TileTitle } from '@/features/console/bits';
import { ButtonLink } from '@/features/campfire/parts';
import { getMcp, isHosted, type HostMcp } from '@/lib/claude/host';
import { Button, Check } from '@/ui/primitives';
import { STALE_DAYS, backupReminder, copyToDrive, setDriveRemind, sizeWords, type CopyResult } from './copy';
import { driveProblem } from './drive';
import { useDriveFailure } from './status';

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "Fri 28 Nov". */
export function shortDay(d: Date): string {
  return `${DAYS[d.getDay()]} ${d.getDate()} ${MONTHS[d.getMonth()]}`;
}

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

/** `/backup-drive`: a copy of the game in his own Google Drive, made on his click. The claude.ai build only. */
export function BackupDriveScreen() {
  const hosted = isHosted();
  useShellBar('Copy to Google Drive', 'a backup you own');
  const mcp = useMcp();
  const profile = useProfile();
  const failure = useDriveFailure();
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<CopyResult | null>(null);

  if (!hosted) return <Navigate to="/more" replace />;

  const d = profile?.settings.driveBackup;
  const lastAt = d?.lastAt ? new Date(d.lastAt) : null;
  const failedLater = failure && (!lastAt || failure.at > lastAt.getTime()) ? failure : null;
  const reminder = backupReminder(profile?.settings, hosted);

  const copy = async () => {
    if (!mcp || busy) return;
    setBusy(true);
    setDone(null);
    try {
      setDone(await copyToDrive(mcp));
    } finally {
      setBusy(false);
    }
  };

  if (mcp === null) {
    return (
      <Page>
        <section className="tile flex flex-col gap-3 p-4 lg:p-5" aria-label="Copy to Google Drive" data-testid="drive-page">
          <TileTitle>Copy to Google Drive</TileTitle>
          <p className="m-0 text-ash" data-testid="drive-no-mcp">
            This view cannot reach your connectors, so nothing can go to Google Drive from here. Save a backup from Backups instead, or open
            Chronicle in Claude on the web or in the app.
          </p>
          <span>
            <ButtonLink to="/vault/data" variant="outline">
              Save a backup another way
            </ButtonLink>
          </span>
        </section>
      </Page>
    );
  }

  return (
    <Page>
      <section className="tile flex flex-col gap-3 p-4 lg:p-5" aria-label="Copy to Google Drive" data-testid="drive-page">
        <TileTitle note={reminder}>A copy you own</TileTitle>
        <p className="m-0 text-ash">
          Your game is saved in your Claude account. This puts a second copy, as a file, in your Google Drive. Each copy is a new file; nothing
          in Drive is overwritten or deleted. Your API key is never in it.
        </p>
        <p className="m-0" role="status" data-testid="drive-state">
          {lastAt ? `Last copied on ${shortDay(lastAt)}${d?.lastBytes ? `, ${sizeWords(d.lastBytes)}` : ''}.` : 'Never copied to Google Drive.'}
        </p>
        {failedLater ? (
          <p className="m-0 rounded-inner bg-slate-2 px-4 py-3 text-chalk" data-testid="drive-problem" data-code={failedLater.code}>
            {`Failed on ${shortDay(new Date(failedLater.at))}: ${driveProblem(failedLater.code)}`}
          </p>
        ) : null}
        {done?.ok ? (
          <p className="m-0 text-ash" data-testid="drive-done">
            {`Copied ${done.name} to your Google Drive, ${sizeWords(done.bytes)}. `}
            {done.file.link ? (
              <a className="link" href={done.file.link} target="_blank" rel="noreferrer">
                Open it
              </a>
            ) : null}
          </p>
        ) : null}
        <span>
          <Button type="button" onClick={() => void copy()} disabled={busy || !mcp} data-testid="drive-copy">
            {busy ? 'Copying' : 'Copy my game to Google Drive now'}
          </Button>
        </span>
        <p className="m-0 text-[13px] text-ash">The first time, Claude asks you to allow Google Drive for this page.</p>
      </section>

      <section className="tile flex flex-col gap-1 p-4 lg:p-5" aria-label="Reminder" data-testid="drive-remind-tile">
        <label className="flex min-h-11 cursor-pointer items-center gap-3">
          <Check checked={!!d?.remind} onChange={(e) => void setDriveRemind(e.target.checked)} data-testid="drive-remind" />
          <span>{`Remind me when the last copy is older than ${STALE_DAYS} days`}</span>
        </label>
        <p className="m-0 text-[13px] text-ash">
          The reminder shows in More and in the Brief. Nothing is copied by itself: a copy happens only when you press the button.
        </p>
      </section>
    </Page>
  );
}
