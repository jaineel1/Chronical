import { Page } from '@/app/Shell';
import { useShellBar } from '@/app/shellContext';
import { datedRepo } from '@/data/datedRepo';
import { useVoiceSession } from '@/features/console/sessionContext';
import { tickRoutine } from '@/features/day/queries';
import { setQuestDone } from '@/features/morning/QuestList';
import { useTtsHub } from '@/lib/claude/useHost';
import { Button } from '@/ui/primitives';
import { briefSentences, type BriefLine, type BriefSection, type BriefTick } from './build';
import { useBrief } from './queries';
import { useReadAloud } from './useReadAloud';

/** The line he sends with "Plan today with Claude". */
export const PLAN_LINE = 'Brief me, then plan today with me.';

function tick(t: BriefTick): Promise<unknown> {
  if (t.kind === 'dated') return datedRepo.setDone(t.id, true);
  if (t.kind === 'quest') return setQuestDone(t.date, t.id, true);
  return tickRoutine(t.id, t.date, true);
}

const PILL: Record<NonNullable<BriefLine['tone']>, string> = {
  time: 'bg-ember/15 text-ember font-medium',
  plain: 'bg-slate-2 text-ash-2',
  late: 'bg-slate-2 text-chalk',
};

function Row({ line }: { line: BriefLine }) {
  const body = (
    <>
      <span className="min-w-0 flex-1 text-[17px] leading-snug">{line.text}</span>
      {line.pill ? (
        <span className={`shrink-0 rounded-full px-3.5 py-1.5 text-[14px] leading-none whitespace-nowrap ${PILL[line.tone ?? 'plain']}`} data-testid="brief-pill" data-tone={line.tone ?? 'plain'}>
          {line.pill}
        </span>
      ) : null}
    </>
  );
  return (
    <li className="border-b border-line last:border-b-0" data-testid="brief-line">
      {line.tick ? (
        <label className="flex min-h-14 cursor-pointer items-center gap-4 py-2">
          <input type="checkbox" className="check m-0 shrink-0" checked={false} onChange={(e) => e.target.checked && line.tick && void tick(line.tick)} aria-label={`Done: ${line.text}`} />
          {body}
        </label>
      ) : (
        <div className="flex min-h-12 items-center gap-4 py-2">{body}</div>
      )}
    </li>
  );
}

function SectionTile({ s }: { s: BriefSection }) {
  return (
    <section aria-label={s.title} className="tile flex min-w-0 flex-col p-5 lg:p-7" data-testid={`brief-${s.id}`}>
      <h2 className="m-0 pb-1 text-[13px] leading-none font-medium tracking-[0.08em] text-ash uppercase">{s.title}</h2>
      <ul className="m-0 flex list-none flex-col p-0">
        {s.lines.map((l) => (
          <Row key={l.key} line={l} />
        ))}
      </ul>
      {s.more ? (
        <p className="m-0 pt-2 text-[14px] text-ash" data-testid="brief-more">
          and {s.more} more
        </p>
      ) : null}
    </section>
  );
}

/**
 * `/brief`: what stands today, what is late, what is coming, how yesterday went, who to reach out to and
 * the week, built from what is stored. "Read it to me" uses the platform's voice where there is one;
 * "Plan today with Claude" is there only where Claude is on the page. Nothing here calls the model.
 */
export function BriefScreen() {
  useShellBar('Brief');
  const brief = useBrief();
  const session = useVoiceSession();
  const tts = useTtsHub();
  const voice = useReadAloud(tts);
  const sections = brief?.sections;

  return (
    <Page wide>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="m-0 font-display text-[22px] leading-tight font-semibold">Your brief</h1>
        <div className="flex flex-wrap gap-2">
          {tts && sections?.length ? (
            voice.reading ? (
              <Button variant="outline" onClick={voice.stop} data-testid="brief-stop">
                Stop
              </Button>
            ) : (
              <Button variant="outline" onClick={() => voice.read(briefSentences(sections))} data-testid="brief-read">
                Read it to me
              </Button>
            )
          ) : null}
          {session ? (
            <Button onClick={() => void session.ask(PLAN_LINE)} data-testid="brief-plan">
              Plan today with Claude
            </Button>
          ) : null}
        </div>
      </div>
      {!sections ? null : sections.length ? (
        <div className="grid grid-cols-1 gap-3 lg:grid-cols-2" data-testid="brief-sections">
          {sections.map((s) => (
            <SectionTile key={s.id} s={s} />
          ))}
        </div>
      ) : (
        <p className="tile m-0 p-5 text-ash" data-testid="brief-empty">
          Nothing to brief yet. Tell Claude your classes, routines and dates, and they show here.
        </p>
      )}
    </Page>
  );
}
