import { Markdown } from '@/features/console/ui/markdown';
import { splitTables } from '../lib';
import '../notebook.css';

/**
 * A page's body: markdown through the console's renderer, and tables as stacked rows (the renderer
 * has no tables, and a wide table does not fit a phone): the first cell leads, the others follow as
 * "Stage: Proposal sent".
 */
export function PageBody({ body }: { body: string }) {
  return (
    <div className="nb-body flex flex-col gap-4" data-testid="page-body">
      {splitTables(body).map((part, i) =>
        part.kind === 'text' ? (
          <Markdown key={i} text={part.text} />
        ) : (
          <ul key={i} className="m-0 flex list-none flex-col p-0" data-testid="page-table" aria-label={part.head.join(', ')}>
            {part.rows.map((row, j) => (
              <li key={j} className="flex flex-col gap-1 border-t border-line py-3 first:border-t-0 first:pt-0">
                <span className="text-[16px] font-semibold leading-snug">{row[0] || '-'}</span>
                {part.head.slice(1).map((h, k) =>
                  row[k + 1] ? (
                    <span key={k} className="text-[16px] leading-[1.55]">
                      <span className="text-ash">{h ? `${h}: ` : ''}</span>
                      {row[k + 1]}
                    </span>
                  ) : null,
                )}
              </li>
            ))}
          </ul>
        ),
      )}
    </div>
  );
}
