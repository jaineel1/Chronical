import { useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { Page } from '@/app/Shell';
import { useShellBar } from '@/app/shellContext';
import { pageRepo } from '@/data/pageRepo';
import { plural } from '@/features/console/bits';
import { Button } from '@/ui/primitives';
import { usePages, useToday } from '../queries';
import { PageForm } from './PageForm';
import { areaLabel, writtenBy } from './words';

/** Every page, pinned first, then the latest written; "New page" is the screen's one primary action. */
export function PageList() {
  const { today, rollover } = useToday();
  const pages = usePages();
  const away = usePages(true);
  const [adding, setAdding] = useState(false);
  const navigate = useNavigate();
  useShellBar('Notebook', pages?.length ? plural(pages.length, 'page') : undefined);
  if (!pages) return <Page>{null}</Page>;

  return (
    <Page>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="m-0 max-w-[60ch] text-[13px] text-ash">Plans and lists that stay true for weeks. Claude keeps them current; you can edit any line.</p>
        {!adding ? (
          <Button onClick={() => setAdding(true)} data-testid="new-page">
            New page
          </Button>
        ) : null}
      </div>

      {adding ? (
        <PageForm
          heading="New page"
          saveLabel="Save page"
          initial={{ title: '', summary: '', area: '', body: '' }}
          onCancel={() => setAdding(false)}
          onSave={async (f) => {
            const clash = await pageRepo.byTitle(f.title);
            if (clash) return `There is already a page called ${clash.title}${clash.archivedAt ? ' (put away)' : ''}. Pick another title, or open that one.`;
            const { page } = await pageRepo.save({ title: f.title, body: f.body, summary: f.summary, area: f.area || undefined, by: 'you' });
            setAdding(false);
            navigate(`/notebook/${page.id}`);
            return undefined;
          }}
        />
      ) : null}

      {pages.length ? (
        <section className="tile flex flex-col p-4 lg:p-5" aria-label="Pages" data-testid="page-list">
          <ul className="m-0 flex list-none flex-col p-0">
            {pages.map((p) => {
              const area = areaLabel(p);
              return (
                <li key={p.id} className="border-t border-line first:border-t-0">
                  <Link to={`/notebook/${p.id}`} className="flex min-h-14 flex-col gap-0.5 py-3 text-chalk no-underline" data-testid="page-row">
                    <span className="flex items-baseline justify-between gap-3">
                      <span className="min-w-0 font-display text-[17px] font-semibold leading-snug">{p.title}</span>
                      {p.pinned ? <span className="shrink-0 text-[13px] text-ash">Pinned</span> : null}
                    </span>
                    {p.summary ? <span className="text-[15px] text-chalk/90">{p.summary}</span> : null}
                    <span className="text-[13px] text-ash" data-testid="page-row-meta">
                      {area ? `${area}, ` : ''}
                      {writtenBy(p, today, rollover)}
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </section>
      ) : !adding ? (
        <p className="m-0 text-ash" data-testid="notebook-empty">
          No pages yet. Ask Claude to write your training program or study plan, or start a page here.
        </p>
      ) : null}

      {away?.length ? (
        <details className="tile p-4 lg:p-5" data-testid="put-away">
          <summary className="flex min-h-11 cursor-pointer items-center justify-between gap-3">
            <span className="font-display text-[17px] font-semibold">Put away</span>
            <span className="text-[13px] text-ash">{plural(away.length, 'page')}</span>
          </summary>
          <ul className="m-0 mt-2 flex list-none flex-col p-0">
            {away.map((p) => (
              <li key={p.id} className="flex min-h-12 items-center justify-between gap-3 border-t border-line py-2 first:border-t-0">
                <Link to={`/notebook/${p.id}`} className="link min-w-0 truncate">
                  {p.title}
                </Link>
                <Button variant="outline" onClick={() => void pageRepo.restore(p.id)} aria-label={`Bring back ${p.title}`}>
                  Bring back
                </Button>
              </li>
            ))}
          </ul>
        </details>
      ) : null}
    </Page>
  );
}
