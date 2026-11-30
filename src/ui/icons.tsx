import type { SVGProps } from 'react';

/**
 * Line icons on a 24px grid: 1.75px stroke, round caps and joins, no fills except where a dot is the
 * point. All draw in `currentColor`, so the parent's text colour decides the colour.
 */
type IconProps = SVGProps<SVGSVGElement> & { size?: number };

function Base({ size = 18, children, ...rest }: IconProps & { children: React.ReactNode }) {
  return (
    <svg
      aria-hidden="true"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.75}
      strokeLinecap="round"
      strokeLinejoin="round"
      {...rest}
    >
      {children}
    </svg>
  );
}

/** A ring with a core: the voice console and its orb. */
export function CoreIcon(p: IconProps) {
  return (
    <Base {...p}>
      <circle cx="12" cy="12" r="8.5" />
      <circle cx="12" cy="12" r="3.25" fill="currentColor" stroke="none" />
    </Base>
  );
}

/** A speech bubble with its tail: the Talk screen. */
export function TalkIcon(p: IconProps) {
  return (
    <Base {...p}>
      <path d="M5.5 4.5h13a2.5 2.5 0 0 1 2.5 2.5v7.5a2.5 2.5 0 0 1-2.5 2.5H11l-4.5 3.5V17h-1A2.5 2.5 0 0 1 3 14.5V7a2.5 2.5 0 0 1 2.5-2.5Z" />
      <path d="M8 10.75h.01M12 10.75h.01M16 10.75h.01" strokeWidth={2.25} />
    </Base>
  );
}

export function SunIcon(p: IconProps) {
  return (
    <Base {...p}>
      <circle cx="12" cy="12" r="4" />
      <path d="M12 2.75v2M12 19.25v2M2.75 12h2M19.25 12h2M5.46 5.46l1.41 1.41M17.13 17.13l1.41 1.41M5.46 18.54l1.41-1.41M17.13 6.87l1.41-1.41" />
    </Base>
  );
}

/** A folded map. */
export function MapIcon(p: IconProps) {
  return (
    <Base {...p}>
      <path d="M3.5 6.25 9 4l6 2.5 5.5-2.25v13.5L15 20l-6-2.5-5.5 2.25Z" />
      <path d="M9 4v13.5M15 6.5V20" />
    </Base>
  );
}

/** A flame over two logs: the nightly Campfire. */
export function FireIcon(p: IconProps) {
  return (
    <Base {...p}>
      <path d="M12 3c.6 2.6 4.5 4.6 4.5 8.75a4.5 4.5 0 0 1-9 0c0-1.9 1-3.1 2-4 .2 1.2.8 2 1.6 2.4C10.6 7.6 11.2 5 12 3Z" />
      <path d="M5 20.5 19 17.5M5 17.5l14 3" />
    </Base>
  );
}

export function PersonIcon(p: IconProps) {
  return (
    <Base {...p}>
      <circle cx="12" cy="8" r="3.75" />
      <path d="M4.75 20.25c.6-3.9 3.6-6.25 7.25-6.25s6.65 2.35 7.25 6.25" />
    </Base>
  );
}

/** Two people: the people tree. */
export function PeopleIcon(p: IconProps) {
  return (
    <Base {...p}>
      <circle cx="9" cy="8.5" r="3.25" />
      <path d="M3 19.5c.5-3.3 2.9-5.25 6-5.25s5.5 1.95 6 5.25" />
      <path d="M15.25 5.5a3.25 3.25 0 0 1 0 6.25M17.5 14.6c1.9.6 3.2 2.3 3.5 4.9" />
    </Base>
  );
}

/** A chest with its clasp: the Vault. */
export function ChestIcon(p: IconProps) {
  return (
    <Base {...p}>
      <path d="M4 10.5V8a3.5 3.5 0 0 1 3.5-3.5h9A3.5 3.5 0 0 1 20 8v2.5" />
      <rect x="3.5" y="10.5" width="17" height="9" rx="2" />
      <path d="M10.5 10.5v3h3v-3" />
    </Base>
  );
}

/** Rising bars: the Now timeline and progress. */
export function BarsIcon(p: IconProps) {
  return (
    <Base {...p}>
      <path d="M5 20v-5M10 20v-9M15 20V7M20 20V4" />
    </Base>
  );
}

export function StarIcon(p: IconProps) {
  return (
    <Base {...p}>
      <path d="m12 3.5 2.6 5.3 5.85.85-4.23 4.12 1 5.83L12 16.85 6.78 19.6l1-5.83L3.55 9.65l5.85-.85Z" />
    </Base>
  );
}

export function PlusIcon(p: IconProps) {
  return (
    <Base {...p}>
      <path d="M12 5v14M5 12h14" />
    </Base>
  );
}

/** Points right; rotate 180deg for back. */
export function ChevronIcon(p: IconProps) {
  return (
    <Base {...p}>
      <path d="m9.5 5.5 6.5 6.5-6.5 6.5" />
    </Base>
  );
}

export function CheckIcon(p: IconProps) {
  return (
    <Base {...p}>
      <path d="m5 12.5 4.5 4.5L19 7.5" />
    </Base>
  );
}

export function CrossIcon(p: IconProps) {
  return (
    <Base {...p}>
      <path d="M6.5 6.5l11 11M17.5 6.5l-11 11" />
    </Base>
  );
}

/** A calendar page with one day marked: the Day place. */
export function CalendarDayIcon(p: IconProps) {
  return (
    <Base {...p}>
      <rect x="3.75" y="5" width="16.5" height="15.25" rx="2.5" />
      <path d="M3.75 9.75h16.5M8.25 3v4M15.75 3v4" />
      <rect x="8.75" y="12.75" width="3.5" height="3.5" rx="0.75" />
    </Base>
  );
}

/** An open book: the Brain place. */
export function BookOpenIcon(p: IconProps) {
  return (
    <Base {...p}>
      <path d="M12 6.75C10.25 5.25 7.5 4.75 3.5 5v13c4-.25 6.75.25 8.5 1.75 1.75-1.5 4.5-2 8.5-1.75V5c-4-.25-6.75.25-8.5 1.75Z" />
      <path d="M12 6.75v13" />
    </Base>
  );
}

/** Four squares, 2 by 2: More. */
export function GridIcon(p: IconProps) {
  return (
    <Base {...p}>
      <rect x="4" y="4" width="6.5" height="6.5" rx="1.5" />
      <rect x="13.5" y="4" width="6.5" height="6.5" rx="1.5" />
      <rect x="4" y="13.5" width="6.5" height="6.5" rx="1.5" />
      <rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1.5" />
    </Base>
  );
}
