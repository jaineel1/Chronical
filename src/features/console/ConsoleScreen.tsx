import { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router';
import { Page } from '@/app/Shell';
import { useShellBar } from '@/app/shellContext';
import { useProfile } from '@/data/hooks';
import type { Pillar } from '@/data/types';
import { useIsDesktop, useNow } from '@/features/campfire/parts';
import { useGoals } from '@/features/editors/queries';
import { useActiveRoutines } from '@/features/morning/queries';
import { DEFAULT_ROLLOVER_HOUR, formatLongDate, todayKey } from '@/lib/dates';
import { dayNoFor } from '@/lib/game/calendar';
import { Conversation } from './Conversation';
import { MoreMenu, freshStartDone } from './MoreMenu';
import { Orb } from './Orb';
import { ORB_PX, shouldPop, type OrbMood } from './orbState';
import { useVoiceSession, type VoiceSession } from './sessionContext';
import { isBusy, micAction, pillText } from './talkText';
import { CloseIcon, MicIcon } from './ui/icons';
import { CardsTile } from '@/features/cards/CardsTile';
import { FeelingsTile } from '@/features/feelings/FeelingsTile';
import { FoodTile } from '@/features/food/FoodTile';
import { GoalsTile } from '@/features/goals/GoalsTile';
import { JourneyTile } from '@/features/journey/JourneyTile';
import { NotebookTile } from '@/features/notebook/NotebookTile';
import { TrackersTile } from '@/features/trackers/TrackersTile';
import { StepsTile } from '@/features/health/StepsTile';
import { DailyCheckTile } from '@/features/coach/DailyCheckTile';
import { UpcomingTile } from '@/features/upcoming/UpcomingTile';
import { AreasTile } from './ui/AreasTile';
import { KnowsTile } from './ui/KnowsTile';
import { NowTile } from './ui/NowTile';
import { NumbersDetail, NumbersTile } from './ui/NumbersTile';
import { PillarsDetail, PillarsTile } from './ui/PillarsTile';
import { QuestsDetail, useSayDoNote } from './ui/QuestsTile';
import { Sheet } from './ui/Sheet';
import { SETUP_OPENERS, SetupTile, TodayDetail, TodayTile } from './ui/TodayTile';
import { useStarters } from './ui/useStarters';
import './console.css';

type Detail = 'today' | 'pillars' | 'numbers' | 'quests';

const DETAIL_TITLE: Record<Detail, string> = {
  today: "Today's routines",
  pillars: 'Pillars',
  numbers: 'Numbers',
  quests: 'Promises and quests',
};

/** No routine and no active goal: the game is waiting to be set up by talking. */
function useNeedsSetup(s: VoiceSession | null): boolean | undefined {
  const routines = useActiveRoutines();
  const goals = useGoals();
  if (s?.needsSetup !== undefined) return s.needsSetup;
  if (!routines || !goals) return undefined;
  return routines.length === 0 && !goals.some((g) => g.status === 'active');
}

/**
 * `/` in the claude.ai build: the home screen. Tiles that show where today stands, and the talk
 * pill that brings up the conversation with Claude. On a phone the conversation is a full-height
 * sheet over the tiles; on a wide screen it stands in a column beside them.
 */
export function ConsoleScreen() {
  const session = useVoiceSession();
  const profile = useProfile();
  const now = useNow(15_000);
  const desktop = useIsDesktop();
  const location = useLocation();
  const navigate = useNavigate();
  // The phone's conversation sheet: the session's, shared with the dock's orb and with every screen (a
  // fake session without it keeps its own).
  const [localTalk, setLocalTalk] = useState(false);
  const shared = !!session?.openTalk;
  const talk = shared ? !!session?.talkOpen : localTalk;
  const sessionRef = useRef(session);
  sessionRef.current = session;
  const setTalk = (on: boolean) => {
    const cur = sessionRef.current;
    if (!cur?.openTalk) setLocalTalk(on);
    else if (on) cur.openTalk();
    else cur.closeTalk?.();
  };
  const [detail, setDetail] = useState<Detail | null>(null);
  const [fresh, setFresh] = useState<{
    routines: number;
    goals: number;
  } | null>(null);
  const [areasSignal, setAreasSignal] = useState(0);
  const text = useRef<HTMLTextAreaElement>(null);
  const needsSetup = useNeedsSetup(session);

  const rollover = profile?.settings.rolloverHour ?? DEFAULT_ROLLOVER_HOUR;
  const date = session?.date ?? todayKey(rollover, now);
  const dayNo = profile ? dayNoFor(profile.startedAt, date, rollover) : undefined;
  // The clock is on the Now tile: the top row stays one line on a phone.
  useShellBar(formatLongDate(date), dayNo !== undefined ? `Day ${dayNo}` : undefined);

  const promisesNote = useSayDoNote(date);
  const starterLines = useStarters({ date, now, rollover, jots: session?.toFile ?? 0 });

  // Arriving from the dock on another screen: open the conversation. From More: open a sheet.
  const arrived = location.state as { talk?: boolean; open?: 'areas' | 'quests' } | null;
  const wantsTalk = arrived?.talk === true;
  const wantsSheet = arrived?.open;
  useEffect(() => {
    if (!wantsTalk && !wantsSheet) return;
    if (wantsTalk) setTalk(true);
    if (wantsSheet === 'quests') setDetail('quests');
    if (wantsSheet === 'areas') setAreasSignal((n) => n + 1);
    navigate('.', { replace: true, state: null });
  }, [wantsTalk, wantsSheet, navigate]);

  // When the microphone opens or an answer starts (by Space, by "Hey Claude"), the conversation comes up.
  const mood = session?.mood;
  const prevMood = useRef<OrbMood | undefined>(mood);
  useEffect(() => {
    if (mood && shouldPop(prevMood.current, mood) && prevMood.current !== undefined) {
      setDetail(null);
      setTalk(true);
    }
    prevMood.current = mood;
  }, [mood]);

  if (!profile || !session) return <Page wide>{null}</Page>;
  const s = session;
  const v = s.voice;
  const name = profile.displayName.trim();
  const busy = isBusy(s);

  function openTalk() {
    setDetail(null);
    if (desktop) text.current?.focus();
    else setTalk(true);
  }

  function opener(line: string) {
    openTalk();
    s.ask(line);
  }

  // The microphone opens inside the press, before anything else happens.
  function mic() {
    v.toggle();
    setDetail(null);
    if (!desktop) setTalk(true);
  }

  const showSetup = needsSetup === true;
  const intro =
    fresh && showSetup ? (
      <p className="m-0 rounded-inner bg-slate-2 px-4 py-3" data-testid="fresh-result">
        {freshStartDone(fresh)} <span className="text-ash-2">Your history stays. Now set new ones with Claude.</span>
      </p>
    ) : null;
  const openers = showSetup ? SETUP_OPENERS : starterLines;

  const conversation = (layout: 'sheet' | 'column') => (
    <Conversation
      session={s}
      layout={layout}
      name={name}
      now={now}
      onClose={layout === 'sheet' ? () => setTalk(false) : undefined}
      intro={intro}
      openers={openers}
      textRef={text}
      setup={showSetup}
    />
  );

  const open = (d: Detail) => () => setDetail(d);
  const focus: Pillar | undefined = s.focus?.pillar;

  const pillRow = (
    <div className="relative z-30 col-span-2 flex items-center gap-2" data-testid="talk-row">
      <div className={`flex h-14 min-w-0 flex-1 items-center rounded-full bg-slate-2 pr-1.5 ${busy || s.mood !== 'idle' ? 'outline-1 outline-ember/50' : ''}`}>
        <button
          type="button"
          onClick={openTalk}
          className="flex h-full min-w-0 flex-1 cursor-pointer items-center gap-3 rounded-full border-0 bg-transparent pr-2 pl-3.5 text-left text-chalk"
          data-testid="talk-pill"
          aria-label={`Talk to Claude. ${pillText(s)}`}
        >
          <Orb mood={s.mood} size={ORB_PX.pill} decorative />
          <span className={`min-w-0 flex-1 truncate ${s.mood === 'idle' && !s.pending.length && !s.toFile ? 'text-ash-2' : 'text-chalk'}`} aria-live="polite">
            {pillText(s)}
          </span>
        </button>
        {v.canListen ? (
          <button
            type="button"
            onClick={mic}
            aria-label={micAction(v)}
            title={micAction(v)}
            aria-pressed={v.mode !== 'off'}
            className={`grid h-11 w-11 shrink-0 cursor-pointer place-items-center rounded-full border-0 ${v.mode !== 'off' ? 'bg-ember text-ember-ink' : 'bg-coal text-chalk'}`}
            data-testid="pill-mic"
          >
            {v.mode === 'chat' || v.mode === 'wake' ? <CloseIcon /> : <MicIcon />}
          </button>
        ) : null}
      </div>
      <Link
        to="/you"
        aria-label={name ? `${name}: open You` : 'Open You'}
        className="grid h-12 w-12 shrink-0 place-items-center rounded-full bg-slate-2 font-display text-[17px] font-semibold text-chalk no-underline"
      >
        {(name[0] ?? 'Y').toUpperCase()}
      </Link>
      <MoreMenu
        freshStart={s.freshStart}
        onFresh={(r) => {
          setFresh(r);
          openTalk();
        }}
        clearTalk={s.turns.length ? s.clearTalk : undefined}
        onCleared={openTalk}
      />
    </div>
  );

  return (
    <Page wide>
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(360px,420px)] lg:items-start" data-testid="console">
        <div className="hs-settle grid min-w-0 grid-cols-2 gap-3" data-testid="tiles">
          {pillRow}
          {/* One thing per place, most urgent first. A tile that stands for a place opens it; a quick act opens its sheet. */}
          <NowTile date={date} now={now} rollover={rollover} to="/now" />
          <JourneyTile date={date} className="col-span-1" />
          {showSetup ? <SetupTile onOpener={opener} /> : <TodayTile date={date} onOpen={open('today')} />}
          <DailyCheckTile date={date} onTalk={opener} className="col-span-2" />
          <StepsTile date={date} className="col-span-2" />
          <UpcomingTile date={date} note={promisesNote} className="col-span-2" />
          <GoalsTile date={date} onTalk={opener} className="col-span-2" />
          <FoodTile date={date} onTalk={opener} className="col-span-2 sm:col-span-1" />
          <FeelingsTile date={date} onTalk={opener} className="col-span-2 sm:col-span-1" />
          <NumbersTile date={date} onOpen={open('numbers')} className="col-span-2 lg:col-span-1" />
          <PillarsTile focus={s.focus} onOpen={open('pillars')} className="col-span-2 lg:col-span-1" />
          <TrackersTile className="col-span-2" />
          <KnowsTile to="/read" onTalk={opener} className="col-span-2" />
          {/* Side by side from 640px: at 175px the notebook's page titles and dates cut to a few letters. */}
          <NotebookTile className="col-span-2 sm:col-span-1" />
          <CardsTile date={date} className="col-span-2 sm:col-span-1" />
          <AreasTile onTalk={opener} openSignal={areasSignal} className="col-span-2" />
        </div>
        {/* Stands where it starts (under the top row) and ends 24px above the window's bottom edge. */}
        {desktop ? <aside className="sticky top-[78px] h-[calc(100dvh-102px)] min-h-[560px]">{conversation('column')}</aside> : null}
      </div>

      {!desktop && talk ? (
        <Sheet title="Conversation with Claude" onClose={() => setTalk(false)} bare wide testId="talk-sheet">
          {conversation('sheet')}
        </Sheet>
      ) : null}

      {detail ? (
        <Sheet title={DETAIL_TITLE[detail]} onClose={() => setDetail(null)} testId={`detail-${detail}`}>
          {detail === 'today' ? <TodayDetail date={date} closed={false} /> : null}
          {detail === 'pillars' ? <PillarsDetail date={date} focus={focus} /> : null}
          {detail === 'numbers' ? <NumbersDetail date={date} /> : null}
          {detail === 'quests' ? <QuestsDetail date={date} /> : null}
        </Sheet>
      ) : null}
    </Page>
  );
}
