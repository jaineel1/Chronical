import { useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import { Page as Screen } from '@/app/Shell';
import { useShellBar } from '@/app/shellContext';
import { pageRepo } from '@/data/pageRepo';
import type { Page } from '@/data/types';
import { BackLink, Button } from '@/ui/primitives';
import { usePage, useToday } from '../queries';
import { PageBody } from './PageBody';
import { PageForm } from './PageForm';
import { areaLabel, writtenBy } from './words';

/** One page, to read and to edit. */
export function PageView() {
  const { id } = useParams();
  const page = usePage(id);
  useShellBar(page?.title ?? 'Notebook', page?.archivedAt ? 'Put away' : page?.pinned ? 'Pinned' : undefined);
  if (page === undefined) return <Screen>{null}</Screen>;
  if (page === null) {
    return (
      <Screen>
        <p className="m-0 text-ash" data-testid="page-gone">
          This page is not here any more.
        </p>
        <BackLink to="/notebook">All pages</BackLink>
      </Screen>
    );
  }
  return <View key={page.id} page={page} />;
}

function View({ page }: { page: Page }) {
  const { today, rollover } = useToday();
  const [mode, setMode] = useState<'read' | 'edit' | 'delete'>('read');
  const navigate = useNavigate();
  const area = areaLabel(page);

  return (
    <Screen>
      <BackLink to="/notebook">All pages</BackLink>

      {mode === 'edit' ? (
        <PageForm
          heading="Edit page"
          saveLabel="Save"
          initial={{ title: page.title, summary: page.summary ?? '', area: page.area ?? '', body: page.body }}
          onCancel={() => setMode('read')}
          onSave={async (f) => {
            await pageRepo.edit(page.id, { title: f.title, body: f.body, summary: f.summary, area: f.area || undefined });
            setMode('read');
            return undefined;
          }}
        />
      ) : (
        <article className="tile flex flex-col gap-4 p-4 lg:p-6" aria-label={page.title} data-testid="page">
          <header className="flex flex-col gap-1">
            <h1 className="m-0 font-display text-[22px] font-semibold leading-tight">{page.title}</h1>
            {page.summary ? <p className="m-0 max-w-[65ch] text-[15px] text-ash">{page.summary}</p> : null}
            <p className="m-0 text-[13px] text-ash" data-testid="page-meta">
              {[area, writtenBy(page, today, rollover), page.pinned ? 'pinned' : '', page.archivedAt ? 'put away' : ''].filter(Boolean).join(', ')}
            </p>
          </header>
          <PageBody body={page.body} />
        </article>
      )}

      {mode !== 'edit' ? (
        <div className="flex flex-wrap items-center gap-3" data-testid="page-actions">
          <Button variant="outline" onClick={() => setMode('edit')} data-testid="page-edit">
            Edit
          </Button>
          <Button variant="outline" onClick={() => void pageRepo.update(page.id, { pinned: !page.pinned })} aria-pressed={!!page.pinned} data-testid="page-pin">
            {page.pinned ? 'Unpin' : 'Pin'}
          </Button>
          {page.archivedAt ? (
            <Button variant="outline" onClick={() => void pageRepo.restore(page.id)}>
              Bring back
            </Button>
          ) : (
            <Button
              variant="text"
              className="min-h-11"
              onClick={() => {
                void pageRepo.archive(page.id).then(() => navigate('/notebook'));
              }}
            >
              Put away
            </Button>
          )}
          {mode === 'delete' ? (
            <span className="flex flex-wrap items-center gap-3" role="group" aria-label="Delete this page">
              <Button
                variant="outline"
                onClick={() => {
                  void pageRepo.remove(page.id).then(() => navigate('/notebook'));
                }}
                data-testid="page-delete-confirm"
              >
                Delete for good
              </Button>
              <Button variant="text" className="min-h-11" onClick={() => setMode('read')}>
                Keep
              </Button>
            </span>
          ) : (
            <Button variant="text" className="min-h-11" onClick={() => setMode('delete')} data-testid="page-delete">
              Delete
            </Button>
          )}
        </div>
      ) : null}
      {page.pinned && mode === 'read' ? <p className="m-0 text-[13px] text-ash">Pinned: Claude reads this page whole in every talk.</p> : null}
    </Screen>
  );
}
