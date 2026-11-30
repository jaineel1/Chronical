import { Page } from '@/app/Shell';
import { useShellBar } from '@/app/shellContext';
import { checkinRepo } from '@/data/checkinRepo';
import { useVoiceSession } from '@/features/console/sessionContext';
import { Markdown } from '@/features/console/ui/markdown';
import { addDays } from '@/lib/dates';
import { Button, Chip, Tile } from '@/ui/primitives';
import { CheckinForm } from './CheckinForm';
import { CrisisLine } from './CrisisLine';
import { MoodBars } from './MoodBars';
import { PATTERN_WINDOW, chipWords, moodWord, one, patterns, series, timeOf, topFeelings, weekCompare } from './lib';
import { useCheckins, useDayLogs, useToday, useWhatHelps } from './queries';

/** Lines to start with in the talk; nothing is sent until he picks one or says his own. */
export const TALK_OPENERS = ['I want to talk about how I am.', 'Today was hard.', 'Something is on my mind.'] as const;

/**
 * `/feelings`: say how you are, talk it through with Claude, and see how you have been. Calmer than
 * the rest of the app: more space, few numbers at the top, no score anywhere. The crisis line is
 * always at the bottom.
 */
export function FeelingsScreen() {
  useShellBar('Feelings', '');
  const today = useToday();
  const session = useVoiceSession();
  const recent = useCheckins(addDays(today, -(PATTERN_WINDOW - 1)), today);
  const logs = useDayLogs(addDays(today, -(PATTERN_WINDOW - 1)), today);
  const helps = useWhatHelps();

  const all = recent ?? [];
  const month = all.filter((c) => c.date > addDays(today, -30));
  const todays = all.filter((c) => c.date === today);
  const week = weekCompare(all, today);
  const named = topFeelings(month, 6);
  const goes = recent && logs ? patterns(all, logs) : [];
  const canTalk = !!session;

  return (
    <Page>
      <div className="flex flex-col gap-5 pb-4" data-testid="feelings-page">
        <Tile title="How are you right now?">
          <CheckinForm date={today} words={chipWords(month)} primary={!canTalk} />
        </Tile>

        {canTalk ? (
          <Tile title="With Claude" data-testid="feelings-talk">
            <p className="m-0 max-w-[60ch] text-ash">Say it the way it is. Claude listens first, and nothing you say here is scored.</p>
            <div className="pt-1">
              <Button type="button" onClick={() => session?.openTalk?.({ openers: TALK_OPENERS })} data-testid="feelings-talk-open">
                Talk it through
              </Button>
            </div>
          </Tile>
        ) : null}

        {todays.length ? (
          <Tile title="Today" note={todays.length === 1 ? '1 check-in' : `${todays.length} check-ins`} data-testid="feelings-today">
            <ul className="m-0 flex list-none flex-col p-0">
              {todays.map((c) => (
                <li key={c.id} className="flex items-start justify-between gap-3 border-t border-line py-2.5 first:border-t-0" data-testid="checkin-row">
                  <div className="flex min-w-0 flex-col gap-0.5">
                    <span>
                      <span className="text-ash">{timeOf(c.at)}</span> {moodWord(c.mood)}
                      {c.feelings?.length ? <span className="text-ash">, {c.feelings.join(', ')}</span> : null}
                    </span>
                    {c.note ? <span className="text-[14px] text-ash">{c.note}</span> : null}
                  </div>
                  <Button type="button" variant="text" className="min-h-11 shrink-0 text-[13px]" onClick={() => void checkinRepo.remove(c.id)} aria-label={`Remove the check-in at ${timeOf(c.at)}`}>
                    Remove
                  </Button>
                </li>
              ))}
            </ul>
          </Tile>
        ) : null}

        <Tile title="How you have been" note="Last 30 days" data-testid="feelings-history">
          {month.length ? (
            <div className="flex flex-col gap-4">
              <MoodBars days={series(month, today, 30)} />
              {week.last !== undefined ? (
                <p className="m-0 text-[14px]" data-testid="feelings-week">
                  The last 7 days averaged {one(week.last)}
                  {week.before !== undefined ? `, the 7 before ${one(week.before)}` : ''}.{' '}
                  <span className="text-ash">From 1, very low, to 5, very good.</span>
                </p>
              ) : null}
              {named.length ? (
                <div className="flex flex-col gap-2">
                  <span className="text-[13px] text-ash">Named most</span>
                  <ul className="m-0 flex list-none flex-wrap gap-2 p-0" data-testid="feelings-named">
                    {named.map((f) => (
                      <li key={f.word}>
                        <Chip>
                          {f.word} <span className="ml-1.5 text-ash-2">{f.count}</span>
                        </Chip>
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}
            </div>
          ) : recent ? (
            <p className="m-0 text-ash">Check in above, and your last 30 days build up here.</p>
          ) : null}
        </Tile>

        {goes.length ? (
          <Tile title="What goes with better days" data-testid="feelings-patterns">
            <ul className="m-0 flex list-none flex-col gap-2 p-0">
              {goes.map((s) => (
                <li key={s} className="max-w-[60ch]">
                  {s}
                </li>
              ))}
            </ul>
            <p className="m-0 text-[13px] text-ash">These go together on your days. They do not say why.</p>
          </Tile>
        ) : null}

        <Tile title="What helps" data-testid="feelings-helps">
          {helps ? (
            <Markdown text={helps.body} />
          ) : helps === null ? (
            <p className="m-0 text-ash">Tell Claude what helps on a hard day, and it keeps the list here.</p>
          ) : null}
        </Tile>

        <CrisisLine />
      </div>

    </Page>
  );
}
