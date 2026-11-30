import type { ReactNode } from 'react';
import { Link } from 'react-router';
import '../console.css';

export type TileTone = 'slate' | 'bone' | 'ember';

const TONE: Record<TileTone, string> = {
  slate: 'tile',
  bone: 'tile-bone',
  ember: 'tile-ember',
};

/**
 * A home-screen tile: filled, rounded, no border. A tile that stands for a place takes `to` and the
 * whole tile is a link to it; a quick act takes `onOpen` and the whole tile opens its sheet. Either way
 * it is one control stretched over the tile (so headings stay headings); controls inside sit above it.
 */
export function Tile({
  tone = 'slate',
  label,
  onOpen,
  to,
  className = '',
  children,
  testId,
}: {
  tone?: TileTone;
  /** What opening the tile does, for screen readers: "Open Numbers". */
  label: string;
  onOpen?: () => void;
  /** The place this tile stands for: the tile links there instead of opening a sheet. */
  to?: string;
  className?: string;
  children: ReactNode;
  testId?: string;
}) {
  return (
    <section
      aria-label={label.replace(/^Open /, '')}
      className={`${TONE[tone]} hs-press relative flex min-w-0 flex-col gap-3 p-4 lg:p-5 ${className}`}
      data-testid={testId}
    >
      {children}
      {to ? (
        <Link
          to={to}
          aria-label={label}
          className="absolute inset-0 z-0 rounded-tile"
          data-testid={testId ? `${testId}-open` : undefined}
        />
      ) : onOpen ? (
        <button
          type="button"
          onClick={onOpen}
          aria-label={label}
          className="absolute inset-0 z-0 cursor-pointer rounded-tile border-0 bg-transparent p-0"
          data-testid={testId ? `${testId}-open` : undefined}
        />
      ) : null}
    </section>
  );
}

/** Content inside a tile that must take presses of its own (above the tile's open button). */
export function Above({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <div className={`relative z-10 ${className}`}>{children}</div>;
}
