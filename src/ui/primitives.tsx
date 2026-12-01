import type { AriaAttributes, ButtonHTMLAttributes, InputHTMLAttributes, ReactNode, TextareaHTMLAttributes } from 'react';
import { Link } from 'react-router';
import type { Pillar } from '@/data/types';
import { ChevronIcon } from './icons';

/* ------------------------------------------------------------------ */
/* Layout                                                              */
/* ------------------------------------------------------------------ */

/**
 * Tile roles (docs/design-ember.md). `slate` is the default dark tile, `bone` the light one for what is
 * read or glanced at, `ember` the one tile per screen that matters now.
 */
export type TileTone = 'slate' | 'bone' | 'ember';

const SEC_TONE: Record<TileTone, string> = { slate: '', bone: 'sec-bone', ember: 'sec-ember' };

/**
 * The top of a tile: a display title on the left, a muted note and an optional action on the right.
 * Followed by a `Section`, the two join into one tile (see `.sec-head` in tokens.css); alone it is a
 * one-line tile.
 */
export function SectionHeader({ title, note, action, tone = 'slate' }: { title: ReactNode; note?: ReactNode; action?: ReactNode; tone?: TileTone }) {
  return (
    <div className={`sec-head ${SEC_TONE[tone]}`}>
      <span className="min-w-0 font-display text-[17px] leading-[1.25] font-semibold">{title}</span>
      <span className="flex items-baseline gap-3">
        {note ? <span className="sec-mute text-right text-[13px]">{note}</span> : null}
        {action}
      </span>
    </div>
  );
}

/** The body of a tile. Directly after a `SectionHeader` it continues that tile; alone it is a tile of its own. */
export function Section({ children, className = '', tone = 'slate' }: { children: ReactNode; className?: string; tone?: TileTone }) {
  return <div className={`sec-body flex flex-col gap-2 ${SEC_TONE[tone]} ${className}`}>{children}</div>;
}

/**
 * One tile in one element: title row (optional) and content. Use this in new markup; `SectionHeader` +
 * `Section` remain for the screens written with them.
 */
export function Tile({
  title,
  note,
  action,
  tone = 'slate',
  className = '',
  children,
  ...aria
}: {
  title?: ReactNode;
  note?: ReactNode;
  action?: ReactNode;
  tone?: TileTone;
  className?: string;
  children?: ReactNode;
  'data-testid'?: string;
} & AriaAttributes & { role?: string; id?: string }) {
  const fill = tone === 'bone' ? 'tile-bone' : tone === 'ember' ? 'tile-ember' : 'tile';
  return (
    <section className={`${fill} flex min-w-0 flex-col gap-2 px-[18px] py-4 lg:p-5 ${className}`} {...aria}>
      {title !== undefined || note !== undefined || action !== undefined ? (
        <div className="flex items-baseline justify-between gap-3">
          <span className="min-w-0 font-display text-[17px] leading-[1.25] font-semibold">{title}</span>
          <span className="flex items-baseline gap-3">
            {note ? <span className={`text-right text-[13px] ${MUTE[tone]}`}>{note}</span> : null}
            {action}
          </span>
        </div>
      ) : null}
      {children}
    </section>
  );
}

/** Secondary text colour for each tile tone. */
export const MUTE: Record<TileTone, string> = { slate: 'text-ash', bone: 'text-bone-mute', ember: 'text-ember-ink/75' };

export function Hairline() {
  return <div aria-hidden="true" className="hairline" />;
}

/* ------------------------------------------------------------------ */
/* Bars                                                                */
/* ------------------------------------------------------------------ */

/** Fill class per pillar. Static strings so Tailwind sees them. */
export const PILLAR_FILL: Record<Pillar, string> = {
  BODY: 'bg-body',
  SKIN: 'bg-skin',
  MIND: 'bg-mind',
  WORK: 'bg-work',
  DOPAMINE: 'bg-dopa',
};

/** Text colour per pillar, for a dot or a glyph next to the pillar's name. */
export const PILLAR_TEXT: Record<Pillar, string> = {
  BODY: 'text-body',
  SKIN: 'text-skin',
  MIND: 'text-mind',
  WORK: 'text-work',
  DOPAMINE: 'text-dopa',
};

/** A small round dot in the pillar's colour. Always sits next to the pillar's name. */
export function PillarDot({ pillar, className = '' }: { pillar: Pillar; className?: string }) {
  return <span aria-hidden="true" className={`inline-block h-2 w-2 shrink-0 rounded-full ${PILLAR_FILL[pillar]} ${className}`} />;
}

/**
 * A round bar. The track is the current text colour at low strength, so it reads on slate and bone alike.
 * Fill: the pillar's colour when `pillar` is given, else the text colour.
 */
export function Bar({
  value,
  max = 10,
  thin = false,
  label,
  pillar,
  className = '',
}: {
  value: number;
  max?: number;
  thin?: boolean;
  label?: string;
  pillar?: Pillar;
  className?: string;
}) {
  const pct = Math.max(0, Math.min(100, (value / max) * 100));
  const h = thin ? 'h-1' : 'h-1.5';
  return (
    <div
      role={label ? 'meter' : undefined}
      aria-label={label}
      aria-valuenow={label ? Math.round(value * 10) / 10 : undefined}
      aria-valuemin={label ? 0 : undefined}
      aria-valuemax={label ? max : undefined}
      className={`bar-track ${h} flex-1 overflow-hidden rounded-full ${className}`}
    >
      <div className={`${h} rounded-full ${pillar ? PILLAR_FILL[pillar] : 'bg-current'}`} style={{ width: `${pct}%` }} />
    </div>
  );
}

/** One row: name | bar | value | optional delta. Used for pillars, sub-stats and skills. */
export function StatRow({
  name,
  value,
  max = 10,
  delta,
  trailing,
  sub = false,
  nameWidth = 84,
  format = (v: number) => v.toFixed(1),
  pillar,
}: {
  name: string;
  value: number;
  max?: number;
  delta?: number;
  trailing?: ReactNode;
  sub?: boolean;
  nameWidth?: number;
  format?: (v: number) => string;
  /** Colours the bar with the pillar's colour. */
  pillar?: Pillar;
}) {
  return (
    <div className={`flex items-center gap-3 ${sub ? 'pl-4 text-[13px] text-ash' : ''}`}>
      <span style={{ width: nameWidth }} className="shrink-0 truncate">
        {name}
      </span>
      <Bar value={value} max={max} thin={sub} pillar={pillar} />
      <span className="w-[32px] shrink-0 text-right tabular-nums">{format(value)}</span>
      {delta !== undefined ? (
        <span className={`w-8 shrink-0 text-right tabular-nums ${delta < 0 ? 'text-bad' : delta > 0 ? 'text-good' : 'text-ash'}`}>
          {delta > 0 ? `+${delta}` : delta}
        </span>
      ) : null}
      {trailing}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Controls                                                            */
/* ------------------------------------------------------------------ */

/** `onEmber` is the primary action on an ember tile: dark pill, ember text (never white on ember). */
type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & { variant?: 'primary' | 'outline' | 'text' | 'onEmber'; size?: 'md' | 'lg' };

/** Class strings for the button looks, for links and other elements that should look like a Button. */
export const BUTTON_CLASS = {
  base: 'inline-flex items-center justify-center gap-2 whitespace-nowrap cursor-pointer transition-transform duration-[120ms] active:scale-[0.98] disabled:cursor-default disabled:opacity-50 disabled:active:scale-100',
  primary: 'h-11 rounded-full px-5 no-underline bg-ember text-ember-ink font-medium border-0 hover:bg-ember-deep',
  outline: 'h-11 rounded-full px-5 no-underline bg-slate-2 text-chalk border-0 hover:bg-line',
  text: 'link bg-transparent border-0 p-0 h-auto',
  onEmber: 'h-11 rounded-full px-5 no-underline bg-ember-ink text-ember font-medium border-0 hover:bg-black',
  lg: 'h-12 px-6 text-[17px]',
} as const;

export function Button({ variant = 'primary', size = 'md', className = '', ...rest }: ButtonProps) {
  // Text buttons carry no box: no height, no horizontal padding, so they align with the text around them.
  const sizes = size === 'lg' ? (variant === 'text' ? 'text-[17px]' : BUTTON_CLASS.lg) : '';
  return <button className={`${BUTTON_CLASS.base} ${BUTTON_CLASS[variant]} ${sizes} ${className}`} {...rest} />;
}

export function Check({ className = '', ...rest }: InputHTMLAttributes<HTMLInputElement>) {
  return <input type="checkbox" className={`check m-0 shrink-0 ${className}`} {...rest} />;
}

/** A pill. With `active` it is a toggle (aria-pressed); selected is chalk with dark text. */
export function Chip({
  children,
  active,
  onClick,
  className = '',
  ...aria
}: { children: ReactNode; active?: boolean; onClick?: () => void; className?: string; title?: string } & AriaAttributes) {
  const cls = `inline-flex min-h-9 items-center rounded-full px-3.5 text-[14px] ${active ? 'bg-chalk text-bone-ink' : 'bg-slate-2 text-chalk'} ${className}`;
  if (onClick) {
    return (
      <button type="button" onClick={onClick} aria-pressed={active} className={`${cls} hit cursor-pointer border-0`} {...aria}>
        {children}
      </button>
    );
  }
  return (
    <span className={cls} {...aria}>
      {children}
    </span>
  );
}

/** Label above the control; the hint sits outside the <label> so it never joins the control's accessible name. */
export function Field({ label, hint, children }: { label: ReactNode; hint?: ReactNode; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-1.5">
      <label className="flex flex-col gap-1.5">
        <span className="text-[13px] text-ash">{label}</span>
        {children}
      </label>
      {hint ? <span className="text-[13px] text-ash">{hint}</span> : null}
    </div>
  );
}

/** Class string for the field look (inputs, selects): slate-2, rounded, no border, 44px. Full width unless given one. */
export const FIELD_CLASS = 'field w-full min-h-11 rounded-inner border-0 bg-slate-2 px-3.5 py-2 text-chalk outline-none';

/** True when a class string sets its own width, so the full-width default must step aside. */
const SETS_WIDTH = /(^|\s)(\w+:)*w-/;

export function TextInput({ className = '', ...rest }: InputHTMLAttributes<HTMLInputElement>) {
  const field = SETS_WIDTH.test(className) ? FIELD_CLASS.replace('w-full ', '') : FIELD_CLASS;
  return <input className={`${field} ${className}`} {...rest} />;
}

export function TextArea({ className = '', ...rest }: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return (
    <textarea
      className={`field w-full resize-y rounded-inner border-0 bg-slate-2 px-3.5 py-3 font-serif text-[16px] leading-[1.5] text-chalk outline-none ${className}`}
      {...rest}
    />
  );
}

/** Big number: label, figure, unit. Used on Campfire and Morning. */
export function NumberTile({ label, value, unit, tone = 'mid' }: { label: string; value: ReactNode; unit?: ReactNode; tone?: 'mid' | 'red' }) {
  return (
    <div className="flex flex-col gap-1">
      <span className="text-[13px] text-ash">{label}</span>
      <span className="figure text-[34px]">{value}</span>
      {unit ? <span className={`text-[13px] ${tone === 'red' ? 'text-bad' : 'text-ash'}`}>{unit}</span> : null}
    </div>
  );
}

/** Empty state that invites the next action instead of describing absence. */
export function Empty({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-start gap-3 rounded-inner border border-dashed border-line p-4 text-ash">
      <span>{children}</span>
      {action}
    </div>
  );
}

/**
 * Back to the list a deep screen came from ("All trackers", "All pages"): a quiet link with a back
 * chevron, 44px high, at the top of the screen's content.
 */
export function BackLink({ to, children, className = '' }: { to: string; children: ReactNode; className?: string }) {
  return (
    <Link to={to} className={`inline-flex min-h-11 items-center gap-1.5 self-start rounded-full pr-3 text-[14px] text-ash no-underline hover:text-chalk ${className}`} data-testid="back-link">
      <ChevronIcon size={18} className="rotate-180" />
      <span>{children}</span>
    </Link>
  );
}
