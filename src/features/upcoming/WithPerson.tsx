import { Link } from 'react-router';
import { useProfile } from '@/data/hooks';
import { DEFAULT_ROLLOVER_HOUR, todayKey } from '@/lib/dates';
import { SectionHeader } from '@/ui/primitives';
import { useDatedWith } from './queries';
import { hoursText, whenWords } from './when';

/** A person's page: the next three open dated items with them. Read-only; renders nothing when there are none. */
export function ComingUpWith({ name }: { name: string }) {
  const profile = useProfile();
  const today = todayKey(profile?.settings?.rolloverHour ?? DEFAULT_ROLLOVER_HOUR);
  const items = useDatedWith(name, 3);
  if (!items?.length) return null;
  return (
    <section aria-label="Coming up with them" className="flex flex-col pt-4" data-testid="coming-up-with">
      <SectionHeader title="Coming up with them" action={<Link to="/upcoming" className="link text-[13px]">All dates</Link>} />
      <ul className="sec-body m-0 flex list-none flex-col">
        {items.map((i) => (
          <li key={i.id} className="flex min-h-11 items-center justify-between gap-3 border-t border-line py-2 first:border-t-0">
            <span className="min-w-0">{i.text}</span>
            <span className={`shrink-0 text-right text-[13px] ${i.date < today ? 'text-bad' : 'text-ash'}`}>
              {whenWords(i.date, today, i.time)}
              {i.hoursLeft ? `, ${hoursText(i.hoursLeft)}` : ''}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}
