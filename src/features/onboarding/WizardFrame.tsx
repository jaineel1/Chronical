import type { ReactNode } from 'react';

/**
 * The wizard sits outside the Shell, so it draws its own compact top row. Content is a 640 px column
 * on desktop and full width with 16 px gutters on phones; the footer (Back, Skip, Continue) is a
 * rounded bar stuck to the bottom above the safe area.
 */
export function WizardFrame({
  title = 'Origin Sheet',
  meta,
  top,
  footer,
  children,
}: {
  title?: string;
  meta?: string;
  /** Rendered first inside the column, e.g. the progress line. */
  top?: ReactNode;
  footer?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="flex min-h-dvh flex-col bg-coal text-chalk">
      <header className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5 px-4 pt-[calc(env(safe-area-inset-top)+16px)] pb-2 lg:px-8 lg:pt-7">
        <span className="min-w-0 font-display text-[22px] leading-[1.2] font-semibold tracking-[-0.01em]">{title}</span>
        {meta ? <span className="shrink-0 text-[13px] text-ash">{meta}</span> : null}
      </header>
      <main className="mx-auto flex w-full max-w-[640px] flex-1 flex-col gap-3 px-4 pt-2 pb-10 md:px-0 lg:pt-6">
        {top}
        {children}
      </main>
      {footer ? (
        <div className="sticky bottom-0 z-10 px-3 pb-[calc(env(safe-area-inset-bottom)+12px)]">
          <div className="mx-auto flex min-h-16 w-full max-w-[640px] items-center gap-5 rounded-full bg-slate-2 py-2.5 pr-2.5 pl-6">{footer}</div>
        </div>
      ) : null}
    </div>
  );
}

/** A quiet empty page while the profile loads: no spinner. */
export function QuietPaper() {
  return <div className="min-h-dvh bg-coal" aria-busy="true" />;
}
