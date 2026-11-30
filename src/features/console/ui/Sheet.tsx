import { useEffect, useRef, type ReactNode } from 'react';
import { CloseIcon } from './icons';
import '../console.css';

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/** Keep Tab inside `box`: from the last control back to the first, and the other way with Shift. */
export function trapTab(e: KeyboardEvent, box: HTMLElement | null): void {
  if (!box) return;
  const items = [...box.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((el) => el.getClientRects().length > 0);
  const first = items[0];
  const last = items[items.length - 1];
  if (!first || !last) {
    e.preventDefault();
    box.focus();
    return;
  }
  const active = document.activeElement;
  const inside = active instanceof Node && box.contains(active);
  if (e.shiftKey && (active === first || active === box || !inside)) {
    e.preventDefault();
    last.focus();
  } else if (!e.shiftKey && (active === last || !inside)) {
    e.preventDefault();
    first.focus();
  }
}

/**
 * A full-height sheet over the home screen: a tile's detail, or the conversation on a phone. Escape
 * and the close button shut it; focus moves into it when it opens, Tab stays inside it, and focus goes
 * back to the opener when it closes. On wide
 * screens a detail sheet is a column of readable width rather than the whole screen.
 */
export function Sheet({
  title,
  note,
  onClose,
  children,
  wide = false,
  bare = false,
  testId,
}: {
  title: string;
  note?: ReactNode;
  onClose(): void;
  children: ReactNode;
  /** Desktop: as wide as the screen allows (the conversation on a phone-sized window). */
  wide?: boolean;
  /** No title row: the content brings its own. */
  bare?: boolean;
  testId?: string;
}) {
  const box = useRef<HTMLDivElement>(null);
  const close = useRef(onClose);
  close.current = onClose;

  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    box.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        // Consumed here: the session's own Esc (stop the answer) leaves a prevented one alone.
        if (e.defaultPrevented) return;
        e.preventDefault();
        close.current();
        return;
      }
      if (e.key === 'Tab') trapTab(e, box.current);
    };
    // Capture: this runs before the session's own window listener, which then sees the Esc prevented.
    window.addEventListener('keydown', onKey, true);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', onKey, true);
      document.body.style.overflow = overflow;
      before?.focus?.();
    };
  }, []);

  return (
    <div className="fixed inset-0 z-50 flex justify-center lg:items-stretch lg:justify-end">
      <div className="hs-fade absolute inset-0 hidden bg-black/55 lg:block" onClick={() => close.current()} aria-hidden="true" />
      <div
        ref={box}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        tabIndex={-1}
        className={`hs-sheet relative flex h-dvh w-full flex-col bg-coal text-chalk outline-none ${wide ? '' : 'lg:max-w-[560px]'} lg:border-l lg:border-line`}
        data-testid={testId}
      >
        {bare ? (
          children
        ) : (
          <>
            <div className="flex shrink-0 items-center gap-3 px-4 pt-[calc(env(safe-area-inset-top)+12px)] pb-2 lg:px-6">
              <h2 className="m-0 min-w-0 flex-1 font-display text-[22px] font-semibold leading-tight">{title}</h2>
              {note ? <span className="shrink-0 text-[13px] text-ash">{note}</span> : null}
              <button
                type="button"
                onClick={() => close.current()}
                className="grid h-11 w-11 shrink-0 cursor-pointer place-items-center rounded-full border-0 bg-slate-2 text-chalk"
                aria-label="Close"
                data-testid="sheet-close"
              >
                <CloseIcon />
              </button>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto px-4 pt-2 pb-[calc(env(safe-area-inset-bottom)+24px)] lg:px-6">{children}</div>
          </>
        )}
      </div>
    </div>
  );
}
