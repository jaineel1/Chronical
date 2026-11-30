/**
 * The path: a 2px line down the left of the column with nodes on it. Each row draws its own piece of
 * the line (above its node and below it), so a stretch can be tinted in a program's pillar colour
 * from one node to another without anything overlapping. Pure presentation.
 */
import type { ReactNode } from 'react';
import { Link } from 'react-router';
import type { Pillar } from '@/data/types';
import { PILLAR_FILL } from '@/ui/primitives';

/** A piece of line: none, the plain 2px line, or 3px in a pillar's colour. */
export type Stretch = 'none' | 'plain' | Pillar;

/** What sits on the line: hollow ahead, filled behind, today the one ember node. */
export type NodeKind = 'today' | 'ahead' | 'behind' | 'none';

const NODE: Record<Exclude<NodeKind, 'none'>, { size: number; cls: string }> = {
  today: { size: 16, cls: 'bg-ember' },
  ahead: { size: 12, cls: 'border-2 border-ash bg-coal' },
  behind: { size: 12, cls: 'bg-chalk' },
};

function Piece({ stretch, top, bottom }: { stretch: Stretch; top: number | string; bottom: number | string }) {
  if (stretch === 'none') return null;
  const plain = stretch === 'plain';
  return (
    <span
      aria-hidden="true"
      data-stretch={stretch}
      className={`absolute left-1/2 -translate-x-1/2 ${plain ? 'w-[2px] bg-line' : `w-[3px] ${PILLAR_FILL[stretch]}`}`}
      style={{ top, bottom }}
    />
  );
}

/**
 * One row of the path. `at` is the distance from the row's top to the centre of its first line of
 * text, where the node sits; `up` is the line above that point and `down` the line below it.
 */
export function PathRow({
  node = 'none',
  at = 10,
  up,
  down,
  children,
  className = '',
  testId,
}: {
  node?: NodeKind;
  at?: number;
  up: Stretch;
  down: Stretch;
  children?: ReactNode;
  className?: string;
  testId?: string;
}) {
  const n = node === 'none' ? undefined : NODE[node];
  return (
    <li className={`relative flex min-w-0 gap-3 ${className}`} data-testid={testId} data-node={node}>
      <span aria-hidden="true" className="relative w-4 shrink-0 self-stretch">
        <Piece stretch={up} top={0} bottom={`calc(100% - ${at}px)`} />
        <Piece stretch={down} top={at} bottom={0} />
        {n ? (
          <span
            className={`absolute left-1/2 block -translate-x-1/2 -translate-y-1/2 rounded-full ${n.cls}`}
            style={{ top: at, width: n.size, height: n.size }}
          />
        ) : null}
      </span>
      <div className="min-w-0 flex-1">{children}</div>
    </li>
  );
}

/** The column of rows. The line sits 20px from a phone's edge (the gutter is 16px). */
export function Path({ children, label, testId }: { children: ReactNode; label: string; testId?: string }) {
  return (
    <ol aria-label={label} className="m-0 -ml-1 flex list-none flex-col p-0" data-testid={testId}>
      {children}
    </ol>
  );
}

/** One main line and one quiet line; a link when it leads somewhere. */
export function Entry({ main, quiet, to, bad = false, lesson = false, testId }: { main: string; quiet?: string; to?: string; bad?: boolean; lesson?: boolean; testId?: string }) {
  const body = (
    <>
      <span className={`block ${lesson ? 'font-serif text-[17px] leading-snug' : 'text-[15px] leading-snug'}`}>{main}</span>
      {quiet ? <span className={`mt-0.5 block text-[13px] leading-snug ${bad ? 'text-bad' : 'text-ash'}`}>{quiet}</span> : null}
    </>
  );
  const cls = 'block min-h-11 rounded-chip py-1 text-chalk no-underline';
  return to ? (
    <Link to={to} className={`${cls} hover:text-chalk [&:hover>span:first-child]:underline [&:hover>span:first-child]:decoration-ash [&:hover>span:first-child]:underline-offset-4`} data-testid={testId}>
      {body}
    </Link>
  ) : (
    <div className={cls} data-testid={testId}>
      {body}
    </div>
  );
}
