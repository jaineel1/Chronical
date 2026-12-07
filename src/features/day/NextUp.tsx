import { useMemo } from 'react';
import { useAllDated } from '@/features/upcoming/queries';
import { useNow } from '@/features/campfire/parts';
import { useVoiceSession } from '@/features/console/sessionContext';
import { useDaySchedule } from '@/features/now/useDaySchedule';
import { formatMinute, gameMinute } from '@/lib/schedule/schedule';
import { Button } from '@/ui/primitives';
import { nextUp, planAction } from './nextStep';
import { useDayToday } from './queries';

/**
 * The next thing on the clock and when, the time now, and the button that asks Claude to plan the day.
 * The button is drawn only where Claude is on the page. A day behind has no "next up".
 */
export function NextUp({ date, now: fixed }: { date: string; /** For tests: the clock. */ now?: Date }) {
  const ticking = useNow(15_000);
  const now = fixed ?? ticking;
  const { today, rollover } = useDayToday();
  const session = useVoiceSession();
  const schedule = useDaySchedule(date);
  const dated = useAllDated();
  const minute = gameMinute(now, rollover);
  const timeline = useMemo(() => schedule?.timeline ?? [], [schedule]);
  const next = useMemo(() => (schedule && dated ? nextUp({ date, today, minute, timeline, dated }) : undefined), [schedule, dated, date, today, minute, timeline]);
  const action = planAction({ date, today, minute, timeline });
  const loaded = !!schedule && !!dated;

  return (
    <section aria-label="Next up" className="tile flex min-w-0 flex-col gap-3 p-5 lg:p-7" data-testid="day-next-up">
      <div className="flex items-baseline justify-between gap-3">
        <h2 className="m-0 font-display text-[22px] leading-tight font-semibold">Next up</h2>
        <span className="text-[17px] text-ash tabular-nums" data-testid="next-clock">
          {formatMinute(now.getHours() * 60 + now.getMinutes())}
        </span>
      </div>
      {loaded && next ? (
        <div className="flex min-w-0 flex-col gap-1.5">
          <p className="m-0 font-display text-[30px] leading-[1.1] font-semibold break-words lg:text-[34px]" data-testid="next-title">
            {next.title}
          </p>
          <p className="m-0 text-[16px] text-ash" data-testid="next-when">
            {next.when}
          </p>
        </div>
      ) : loaded ? (
        <p className="m-0 text-[17px] leading-snug text-ash" data-testid="next-nothing">
          Nothing on the clock. Tell Claude your day.
        </p>
      ) : null}
      {session && loaded ? (
        <Button className="mt-auto h-14 w-full text-[17px]" onClick={() => void session.ask(action.line)} data-testid="plan-with-claude">
          {action.label}
        </Button>
      ) : null}
    </section>
  );
}
