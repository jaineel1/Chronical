import { useLayoutEffect, useRef } from 'react';
import { Link } from 'react-router';
import { screenOf } from './places';

/**
 * The row of siblings under the top bar: on a screen that belongs to Day, Journey or Brain, a link to
 * each screen of that place, the current one filled. Scrolls sideways on a phone, with the current
 * chip brought into view. Nothing on Home, More or a screen of no place.
 */
export function HubStrip({ pathname, hosted }: { pathname: string; hosted: boolean }) {
  const found = screenOf(pathname, hosted);
  const row = useRef<HTMLUListElement>(null);
  const current = found?.screen.to;

  useLayoutEffect(() => {
    const ul = row.current;
    const on = ul?.querySelector<HTMLElement>('[aria-current="page"]');
    if (!ul || !on) return;
    // Only the row scrolls, never the page (the list is the chips' offset parent).
    const left = on.offsetLeft;
    if (left < ul.scrollLeft || left + on.offsetWidth > ul.scrollLeft + ul.clientWidth) ul.scrollLeft = Math.max(0, left - 16);
  }, [current]);

  if (!found) return null;
  const { place, screen } = found;
  return (
    <nav aria-label={place.label} className="min-w-0" data-testid="hub-strip" data-place={place.id}>
      <ul
        ref={row}
        className="relative m-0 flex list-none gap-2 overflow-x-auto px-4 pt-1 pb-2 [scrollbar-width:none] lg:px-8 [&::-webkit-scrollbar]:hidden"
      >
        {place.screens.map((s) => {
          const on = s.to === screen.to;
          return (
            <li key={s.to} className="shrink-0">
              <Link
                to={s.to}
                aria-current={on ? 'page' : undefined}
                className={`inline-flex min-h-11 items-center rounded-full px-4 text-[14px] whitespace-nowrap no-underline ${
                  on ? 'bg-chalk font-medium text-bone-ink' : 'bg-slate-2 text-chalk hover:bg-line'
                }`}
                data-testid={`hub-${s.to.slice(1)}`}
              >
                {s.label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
