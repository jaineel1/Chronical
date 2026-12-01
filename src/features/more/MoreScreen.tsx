import { Link } from 'react-router';
import { Page } from '@/app/Shell';
import { useShellBar } from '@/app/shellContext';
import { places } from '@/app/places';
import { TileTitle } from '@/features/console/bits';
import { isHosted } from '@/lib/claude/host';
import { useBackupReminder } from '@/features/backup/queries';
import { moreGroups } from './moreList';

/**
 * /more: everything outside the five places' rows, grouped, one line each; then every place with its
 * screens, so nothing is ever lost.
 */
export function MoreScreen() {
  const hosted = isHosted();
  const driveBackup = useBackupReminder();
  const groups = moreGroups(hosted, { driveBackup });
  useShellBar('More', 'everything else');
  return (
    <Page>
      {groups.map((g) => (
        <section key={g.title} className="tile flex flex-col gap-1 p-4 lg:p-5" aria-label={g.title} data-testid={`more-${g.title.toLowerCase().replace(/\s+/g, '-')}`}>
          <TileTitle>{g.title}</TileTitle>
          <ul className="m-0 flex list-none flex-col p-0 pt-1">
            {g.items.map((it) => (
              <li key={it.label} className="border-t border-line first:border-t-0">
                <Link to={it.to} state={it.state} className="flex min-h-11 flex-col justify-center gap-0.5 py-2 text-chalk no-underline" data-testid="more-row">
                  <span>{it.label}</span>
                  <span className="text-[13px] leading-snug text-ash">{it.what}</span>
                  {it.alert ? <span className="text-[13px] leading-snug text-chalk" data-testid="more-row-alert">{it.alert}</span> : null}
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ))}
      <section className="tile flex flex-col gap-1 p-4 lg:p-5" aria-label="Every place" data-testid="more-places">
        <TileTitle note="the bar at the bottom">Every place</TileTitle>
        <ul className="m-0 flex list-none flex-col p-0 pt-1">
          {places(hosted)
            .filter((p) => p.screens.length)
            .map((p) => (
              <li key={p.id} className="flex flex-col gap-2 border-t border-line py-3 first:border-t-0">
                <span className="text-[13px] text-ash">{p.label}</span>
                <span className="flex flex-wrap gap-2">
                  {p.screens.map((s) => (
                    <Link key={s.to} to={s.to} className="inline-flex min-h-11 items-center rounded-full bg-slate-2 px-4 text-[14px] text-chalk no-underline">
                      {s.label}
                    </Link>
                  ))}
                </span>
              </li>
            ))}
        </ul>
      </section>
    </Page>
  );
}
