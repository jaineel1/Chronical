import { Link, useNavigate } from 'react-router';
import { TileTitle, plural } from '@/features/console/bits';
import { Above, Tile } from '@/features/console/ui/Tile';
import { writtenAtOf } from '@/data/pageRepo';
import { agoLabel } from './format';
import { useLatestPages, useToday } from './queries';

/** The tile lists this many pages, the most recently written. */
export const TILE_PAGES = 3;

/** Home: the notebook's count and its latest pages. Nothing with no pages. */
export function NotebookTile({ className }: { className?: string }) {
  const { today, rollover } = useToday();
  const pages = useLatestPages();
  const navigate = useNavigate();
  if (!pages?.length) return null;
  return (
    <Tile label="Open Notebook" onOpen={() => navigate('/notebook')} className={className} testId="tile-notebook">
      <TileTitle note={plural(pages.length, 'page')}>Notebook</TileTitle>
      <Above>
        <ul className="m-0 flex list-none flex-col p-0">
          {pages.slice(0, TILE_PAGES).map((p) => (
            <li key={p.id} className="border-t border-line first:border-t-0">
              <Link to={`/notebook/${p.id}`} className="flex min-h-11 items-baseline justify-between gap-3 py-2 text-chalk no-underline" data-testid="tile-page">
                <span className="min-w-0 truncate">{p.title}</span>
                <span className="shrink-0 text-[13px] text-ash">{agoLabel(writtenAtOf(p), today, rollover).replace(/^on /, '')}</span>
              </Link>
            </li>
          ))}
        </ul>
      </Above>
    </Tile>
  );
}
