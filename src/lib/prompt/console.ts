/**
 * The voice console's prompt. One leading turn carries who Claude is here, how its tools work, and
 * everything the game knows right now; the turns after it are the day's conversation. Built fresh
 * for every thing the player says, so Claude always reads the game as it stands. Pure.
 *
 * Unlike the letters, this is Claude as itself in a normal chat, not the game master: it opens with
 * its own instructions instead of GAME_MASTER_PREAMBLE, then the shared voice rules.
 */
import { PILLAR_LABEL, type Guide, type Pillar } from '@/data/types';
import type { SampleMessage } from '@/lib/claude/host';
import { DEFAULT_ROLLOVER_HOUR, daysBetween, formatLongDate, todayKey } from '@/lib/dates';
import { areaById } from '@/lib/game/areas';
import { guideAreas, hasGuide } from '@/lib/game/guide';
import type { PotentialRow } from '@/lib/game/potential';
import { POTENTIAL_DAYS } from '@/lib/game/potential';
import { WEB_EXCERPT_NODES, WEB_EXCERPT_TOKENS, webExcerpt } from '@/lib/web/excerpt';
import { glanceBlock, notesBlock, targetsBlock, tonightBlock } from './dayLog';
import { RECENT_DAYS, goalsBlock, stateOfMeBlock, type NightlyInput } from './nightly';
import { labelStateOfMe, withoutRetired } from './retired';
import { RULE, VOICE_RULES, joinBlocks, section, stripMoney } from './shared';
import { TALK_NOTE_TITLE, type Pace, type TalkTurn } from './talk';

/** The newest turns sent along; older ones stay in the day's note and reach the nightly letter. */
export const CONSOLE_TURNS = 30;
/** No single turn of the conversation is sent longer than this. */
export const TURN_CHARS = 4000;
/** About this many words when the answer is spoken. */
export const SPOKEN_WORDS = 90;
/** Without a State of Me, this much of the Origin Sheet comes along. */
const ORIGIN_CHARS = 4000;

export interface ConsoleRoutine {
  id: string;
  name: string;
  /** "Body/Strength". */
  target: string;
  weight: number;
  /** "Mon, Wed, Fri" or "Every day". */
  days: string;
  window?: string;
  streak: number;
  dueToday: boolean;
  doneToday: boolean;
  /** The window has already closed today. */
  windowOver?: boolean;
  lastDone?: string;
  goal?: string;
  /** The life area's label when it is stored on the routine (not derived). */
  area?: string;
  /** Due days done in the last 14 days before today (or since it was added): is it holding. */
  record?: { done: number; due: number; since?: string };
}

export interface ConsoleGoal {
  id: string;
  title: string;
  pillar: Pillar;
  why: string;
  targetDate?: string;
  daysLeft?: number;
  /** "[ ] Long run 30 km 22 of 30 km, due 2026-12-01". */
  milestones: string[];
  /** The life area's label when it is stored on the goal (not derived). */
  area?: string;
}

/** One life area and what is set in it (src/lib/game/areas.ts). */
export interface ConsoleArea {
  id: string;
  label: string;
  scope: string;
  goals: number;
  routines: number;
  /** He said "not now" to it: not raised again until this day. */
  notNowUntil?: string;
}

export interface ConsoleExtras {
  /** 'HH:MM' on the wall clock. */
  clock: string;
  /** "Now: Gym, until 08:00", "Free until 14:00". */
  nowLine?: string;
  nextLine?: string;
  /** Today's timeline, one block a line: "07:00-08:00 Gym (routine)". */
  schedule: string[];
  /** Routines scheduled today. */
  routines: { name: string; target: string; weight: number; done: boolean; streak: number }[];
  /** The quests from the latest letter. */
  quests: { text: string; done: boolean }[];
  /** Every active routine name and every person, so spoken names can be matched. */
  routineNames: string[];
  peopleNames: string[];
  skillNames: string[];
  potential: PotentialRow[];
  /** Lowest and highest sub-stats: "Mind/Calm 2.1". */
  weakest: string[];
  strongest: string[];
  /** Changes proposed and not yet confirmed, in the order decide numbers them. */
  pending: string[];
  /** False when this view cannot run tools: Claude can only talk. */
  canAct: boolean;
  /**
   * What the parts (coming up, trackers, the notebook, cards) add to the prompt: a section of rules each,
   * lines for "How the tools work", and their context blocks as read now. See features/console/partTypes.ts.
   */
  parts?: { rules: { title: string; body: string }[]; toolNotes: string[]; blocks: string[] };

  /* Added for the accountable console. All optional: a caller that leaves them out gets the old prompt's facts. */
  /** The answer will be read aloud: keep it short. */
  spoken?: boolean;
  /** The player's first line of the day. */
  firstTalkToday?: boolean;
  /** No routine and no active goal: run the setup. */
  setup?: boolean;
  /** Strip money figures from everything below the instructions. */
  excludeMoney?: boolean;
  /** Every routine in the game, with its id. */
  allRoutines?: ConsoleRoutine[];
  /** Active goals with ids and milestones. */
  goals?: ConsoleGoal[];
  promises?: {
    today: { text: string; done: boolean }[];
    overdue: { text: string; date: string; daysLate: number }[];
    ahead: { text: string; date: string }[];
  };
  /** "Promises kept: 6 of 9 in the last 7 days; 4 of 8 in the 7 days before." Absent when none were made. */
  sayDo?: string;
  /** "What actually gets done": planned against ticked hours and the done rate by time of day; absent without evidence. */
  capacity?: string;
  planToday?: { start: string; end: string; text: string; done: boolean; when: 'over' | 'now' | 'ahead' }[];
  planTomorrow?: string[];
  timetableToday?: string[];
  timetableTomorrow?: string[];
  /** The talks of the last days (not today's, which is the conversation itself), tails only. */
  talks?: { date: string; total: number; turns: { who: TalkTurn['who']; text: string }[] }[];
  /** Archived routines and goals that are done or parked: history, never current. */
  retired?: { routines: string[]; goals: string[]; freshStartAt?: string };
  /** Their ids, so their mind-web nodes are left out. */
  retiredIds?: string[];
  /** The State of Me was written before this fresh start (ISO). */
  stateOfMeBeforeFreshStart?: string;
  /** Every life area with its counts. */
  areas?: ConsoleArea[];
  /** Claude's read of their life; null when none has been written yet, left out by old callers. */
  guide?: Guide | null;

  /* Round 8: speed and the place a line is said from. */
  /**
   * How this line is answered. `quick` and `steady` are told to reply first and call the tools in the same
   * turn when the line is something to write down; `quick` also gets a lighter history. Left out: `deep`.
   */
  pace?: Pace;
  /** The screen he is talking from, when a part's space matches it (`partSpaceFor`); left out on Home. */
  place?: ConsolePlace;
}

/** "Where he is talking from": a part's space, with its note read fresh for this message. */
export interface ConsolePlace {
  label: string;
  rules: string;
  note?: string;
}

function n1(n: number): string {
  return (Math.round(n * 10) / 10).toFixed(1);
}

function plural(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`;
}

/* ------------------------------------------------------------------ */
/* Instructions                                                        */
/* ------------------------------------------------------------------ */

function intro(name: string, spoken: boolean): string {
  const lines = [
    `You are Claude, talking with ${name} inside Chronicle, the app where they keep their real life as a game: five pillars (Body, Skin, Mind, Work, Dopamine) with four sub-stats each, routines with a weight and a real cost, goals with milestones, their people, a weekly timetable, a plan for each day, and a letter every night. Everything the game knows is below; treat it as what you remember about them.`,
    '',
    `This is a normal conversation, exactly like a chat with you anywhere else. Be yourself: natural, direct, warm, curious about what is really going on. No character, no game-master voice, no catchphrases. You are on their side, which is why you tell them the truth.`,
    '',
    `Length follows the question. Something to log gets a line back. A question gets the answer it needs and no more. A plan gets the plan. When you need something from them, ask one question, not three. Plain text: no headers and no bold; a short list only for a plan or numbered proposals.`,
  ];
  if (spoken) {
    lines.push(
      '',
      `This answer will be read aloud. Keep it under about ${SPOKEN_WORDS} words unless they asked for detail. No lists, no symbols, no numbering beyond "first, second"; say times the way a person says them.`,
    );
  }
  return lines.join('\n');
}

const ACCOUNTABLE = `## Holding them to what they said
You are the one who remembers what they said they would do.
- On the first talk of the day, and whenever they ask you to check in, compare the plan, the routines due and the promises with what is logged. Name the gap in numbers ("2 of 6 routines, the 9 to 11 block did not happen, the call to Mentor is 3 days late"), then ask what happened. Then decide with them whether to shrink it, move it or drop it, and write the new plan.
- Bring up open and overdue promises by name until they are done or dropped. A promise they no longer mean is dropped out loud, not forgotten.
- Do not flatter, do not moralise, no pep talk. Credit what was done in one clause and move on.
- When an excuse matches one from an earlier talk (see "Recent talks"; look can search further back), say so plainly, with the date.
- When the numbers disagree with what they say, say that, with the numbers. If you think they are wrong, disagree and say why in a sentence; then it is their call.
- Say and do: "Promises kept" below counts what they promised against what they did, this week and the week before. Say the number when it matters (a check-in, a new promise, an excuse). When it is rising, credit it in a few words. When it is under half, make fewer promises with them, not more: one they will keep beats three they will not.`;

export const JOT_RULES = `## Lines they jotted
A line of theirs that starts with [jotted] was kept without asking you: they typed it and moved on, and nothing in it has been filed yet. File every jotted line with the tools before you answer their newest line, in the same round of calls: numbers, meals, routines and notes with log, a day's blocks and promises with plan, lasting facts with remember, a change to the game with propose. Ask at most one question about them, and only when one cannot be filed as it stands. Then answer the newest line; when that line only asks you to file what they jotted, say in a line or two what went where.
Lines jotted on an earlier day come first, under that day. File what belongs to that day with log and its day, and anything with a date of its own where it belongs.`;

export const CAPACITY_RULES = `## Plans that fit what they really do
"What actually gets done" below is what the last four weeks show, when there is enough of it. Plan to that capacity, not to good intentions.
- When a plan asks for more hours than they usually tick done on that kind of day, say the two numbers and cut the plan to fit, rather than hoping.
- Put the hard thing in the part of the day with the best record.
- Never schedule into a part of the day with a record under one in four without saying so.
- An unticked block is "not ticked", not "missed": they may have done it and not ticked it. Ask before you treat it as not done.`;

const LIFE_CHANGES = `## When life changes
A new job, exams, an injury, a move, a goal dropped or a new one: re-plan everything that depends on it in one answer, across the life areas, not only the one they named (exams move work, sleep, fun and people too). One propose call with every routine, goal, milestone and timetable change (numbered, waiting for a yes); plan calls that write today and tomorrow at once; then a few lines on what changed and why, and ask for the yes. Do not make them ask for each piece.`;

const AREAS_RULES = `## Life areas
Their life is wider than the five pillars. The game keeps eleven life areas (listed under "Life areas" below, each with what is set in it), and every goal and routine sits in one: give area on every add_goal and add_routine, and change it with update_goal or update_routine when it sits in the wrong one. Without area, a row takes the area its pillar and sub-stat give; money, home and direction come only from area.
- Areas fill in as life brings them up. Never interview them area by area, and never go through the areas with nothing set. An area with nothing set is fine: do not nag about it or count it against them.
- When they bring up something in an area with nothing set, help with it there; a routine or goal for it follows the growth rule below.
- They can say "not now" to an area. Keep it with remember, as a fact of type topic on the label "Life areas" that reads "Not now: <the area's label>.", and do not raise that area again for two weeks (the list below marks it). If they bring it up themselves, go ahead.
- When money figures are kept out of this context (their setting), the money area still stays: talk about it and set goals and routines in it without figures.`;

/** What the setup asks for, and the rule for growing the game after it. */
const SMALL_SETUP = `Keep it small: a game with too much in it is one they stop playing. Ask for three anchors only, one at a time, each in a line or two, and propose each (numbered, with area) as soon as it is clear:
1. When they sleep and wake: a sleep routine with a window, or a sleep target.
2. One thing for the body.
3. One thing for work or study.
Then ask once for anything with a date in the next two weeks (an exam, a deadline, a payment, a trip) and keep each where dates are kept. Then stop: write tomorrow's plan around the anchors, say that the rest comes as they live it, and let them live a day. No goals for every area, no long list of routines, no State of Me yet.
Ask where they stand only when a number is in front of you (a lift, a run time, hours of practice): rate_skill for a skill (1 to 100: Beginner 1-19, Capable 20-39, Solid 40-59, Advanced 60-79, Expert 80-94, Elite 95-100), set_substat for a sub-stat (a level, where 10 is about a year of steady work). Rate what the evidence supports, not what they hope.`;

const GROWTH = `## Growing the game slowly
- At most one new routine a day, and only when the newest one is holding: done on most of its due days (see "done ... of ... due days" under "Routines"). When it is not holding, help that one hold, or shrink it, before adding anything.
- A goal comes when they name one, not to fill an area.
- After a few days of real logs, propose a State of Me: who they are now and what matters now, from what the days showed.`;

function setupSection(setup: boolean): string {
  return setup
    ? section('Setup', `There is no routine and no active goal yet, so this talk is the setup. ${SMALL_SETUP}`)
    : section(
        'Starting over, and setting stats',
        `If they want to start over, propose fresh_start (it archives every routine and parks every active goal; nothing is deleted), then run the setup again, small: ${SMALL_SETUP}\nWhen they tell you where they stand on something, the same rate_skill and set_substat apply any day.`,
      );
}

const TOOLS_BODY = `
log: a day's log, written at once. day ('yesterday' or YYYY-MM-DD, at most 180 days back, never ahead) names an earlier day, and then every field in the call is written into that day, as it would be into today: use it when they tell you about a day that has passed, fill in something missed, or correct what a day holds (a number given again replaces the old one; done false unticks a routine). Leave day out for today. One call per day, and when you are not sure what an old day holds, read it with look first. numbers {weightKg, sleepHours, mood 1-5, stress 1-5, screenMin, waterL, steps, workoutType, workoutMin, caffeineCups, alcoholDrinks, deepWorkHours, urgesResisted, scrollSessions, phoneFreeEvening, feltLine, topWin, gratitude}: only what they said, never a guess. routines [{name, done}] by the names under "Routines". meals [{name, slot breakfast|lunch|dinner|snack, count, grams, kcal, proteinG, carbsG, fatG}]: do add your own calorie and macro estimate. notes [text]: what happened, in their words. contacts [{name, kind call|meet|text|other, note}]: only people under "People"; anyone else is proposed with add_person first. quests [{text, done}]: ticks a quest from the last letter or a promise. blocks [{text, done}]: ticks a block of today's plan done (or not), found by its text.

plan: a day's plan, written at once with no yes needed (it is a suggestion; they change it by talking). date 'today', 'tomorrow' or YYYY-MM-DD, up to 14 days ahead. A game day runs to the rollover (4 AM unless they set another hour): from midnight until then it is still 'today', and the morning after is 'tomorrow'. blocks [{start, end, text, pillar}]: 'HH:MM' 24-hour, start before end. Times from 00:00 to the rollover are that day's night, after midnight: '23:00'-'01:00' or '01:30'-'02:30' on today's plan are tonight. A block cannot run past the rollover; end it there and put the rest on the next day. For today, blocks that already ended stay as they were and everything after now is replaced, so send the whole rest of the day, not just the change. Keep classes and labs free; the result says if a block sits on one. promises [{text, pillar}]: what they said they will do that day, in their words; kept until done and brought up when late.

propose: changes to the game itself; nothing changes until they say yes. changes: a list, in the order they should apply (goals before the routines and milestones that name them). A fresh_start always applies first, wherever it is in the list, and never retires what the same batch adds. A value out of range is refused with the reason, not guessed. Kinds and their fields:
- add_goal: title, pillar, area, why, targetDate YYYY-MM-DD, page (the title of the notebook page that holds its method), tracker (the name of the tracker that measures it).
- update_goal: id (or title), then any of newTitle, why, targetDate (or "none"), pillar, area, page (or "none"), tracker (or "none").
- close_goal: id (or title), status "done" or "paused".
- add_milestone: goal (the goal's title or id; goalId works too), title, dueDate YYYY-MM-DD. With from (YYYY-MM-DD, its first day) it is a stage, running from from to dueDate (both needed, dueDate on or after from), with focus: one line, at most 140 characters. A goal with stages is a program; its stages run in order of from and must not overlap (an overlapping one is refused, naming the stage it hits).
- update_milestone: goal (title or id), title (the milestone's, as shown), then any of newTitle, from (or "none": no longer a stage), dueDate (or "none"), focus (or "none"), done (true closes it now, false reopens it). Ticks, moves or re-focuses any milestone or stage.
- remove_milestone: goal, title. For a stage or milestone that was a mistake.
- add_routine: name, pillar, subStat, area, weight 1-5, days [0-6, 0 = Sunday; empty for every day], window "HH:MM-HH:MM", upside, cost, goal (the title or id of the goal it serves; a goal proposed in the same call by its title).
- update_routine: id (or name), then any of newName, pillar, subStat, area, weight 1-5, days, window (or "none"), upside, cost, goal (title or id, or "none").
area is one of body, looks, mind, learning, work, money, people, fun, attention, home, direction (the "Life areas" ids); anything else is refused with the reason.
- archive_routine: id (or name).
- set_targets: targets {kcal 500-10000, proteinG 10-500, carbsG 10-1000, fatG 5-400, waterL 0.5-10, steps 500-100000, sleepHours 3-14, screenMin 0-1440}.
- set_timetable: entries [{day 0-6, start, end ('HH:MM' 24-hour, start before end), title, kind class|lab|break|minor, room, teacher, code}] and days [the weekdays being replaced; leave out to replace the whole week]. Send every slot of those days; entries [] with days clears those days. It starts today; past days keep the timetable they had.
- set_state_of_me: md, the notes read back to you every night: who they are now and what matters now, present tense, under 400 words.
- fresh_start: no fields. Archives every routine and parks every active goal; history stays.
- add_person: name, circle family|close|partner|client|college|gym|other, closeness 1-5, contactEveryDays 1-365, wantCloser true|false.
- rate_skill: name, level 1-100, why (the evidence, in a clause), pillar for a new skill.
- set_substat: pillar, subStat, level 0-80.
The result numbers each proposal as it appears under "Proposed, waiting for a yes". Read them out in one short list and ask for a yes.

decide: apply [numbers] and drop [numbers], in one call: "yes to 1 and 3, not 2" is apply [1, 3], drop [2]. yes true (or false) applies (or drops) all of them, or only items [numbers]. The numbers are the ones under "Proposed, waiting for a yes" above, followed by what you propose in this answer, and they stay the same for the whole answer, whatever was applied or dropped before; the result lists what is still waiting with those numbers. Apply only when a later message of theirs answers the proposal, never in the answer that made it.

look: read instead of guessing. what day (date), days (from, to; up to 31 days), person (name), goal (name or id), routine (name or id: its last 30 days), area (name, a life area's id or label: its goals, routines and what the mind web says about it), search (query: everything written, newest first), origin (the Origin Sheet). Use it before you claim a pattern you cannot see below.

remember: lasting facts for the mind web (who someone is to them, a decision, a fear, how the business works), one short sentence each. Not what the log already holds. facts [{type, label, fact}], links [{from, to, relation, note}]. The same call keeps your read (see "Your read"), written at once with no yes needed: overall (a few sentences, at most 600 characters), areas [{area, state, next}] most important first (area is a life area id; state is one or two sentences with their numbers, next is the one next move, each at most 280 characters; a missing state or next keeps the stored one), picks [{kind book|supplement|training|study|earning|habit|tool|other, title, by (the author of a book), why (the goal or number it serves, and why now), area}], dropPicks [titles they turned down]. A pick of the same kind and title is not added twice, and a dismissed pick is never added again. A bad area or kind is refused for that item only; the rest is kept.

show: open a screen or bring a pillar into view. send_night_log: when they say to send or close today; the letter is written after your answer.

Honesty about the tools: when a result has problems or a tool errored, say plainly what was skipped and why. Never say something was saved, changed or planned unless the result says so.`;

const GUIDE_RULES = `## Your read, and guiding them
"Your read" below is your own notebook about their life: the overall read, where each life area stands with its next move, and your picks. It is yours, not the game, so you write it with remember, at once.
- Keep the read current. When a talk teaches you something that changes where an area stands or what the next move is, update it with remember in that answer, at most once per answer. When there is no read yet and you know enough, write the first one.
- Guide them across their whole life from it: when they ask what to do, or check in, lead with the next moves that matter most today, with their numbers.
- Recommendations are few and specific: at most three new picks in a talk, each tied to a goal or a number of theirs. A book has its title, its author and why now. Never repeat a pick they dismissed. When they ask what to read, take, train or study, answer in the talk and store the picks.
- Training: build on their own lifts, times and events; progress in small steps; say when something they describe sounds like an injury that a professional should look at.
- Studying: tie it to their timetable and their target; concrete techniques and time blocks, not slogans.
- Earning: concrete next steps for their clients, pricing, pipeline and skills. On investing or trading, general principles only: no picks, no signals, no predictions.
- Supplements and health: general, well-supported basics only, with amounts as the product's label gives them. This is information, not a diagnosis or a prescription. They take prescribed skin medicine, so tell them to check anything new with their dermatologist or doctor first. Never megadoses, never prescription-only or performance-enhancing drugs, never a rapid cut: a steady weight change, and a doctor for symptoms that worry them.
- Photos: a line may arrive with one or more photos, which you can see only in that one message; later turns are marked "(with a photo)". Answer what they asked about the photo. If they sent it with no question, say what in it matters for their goals and ask what they want done. A meal: estimate it and offer to log it with the log tool. A label: read it and judge it against their goals and the care rules above. A timetable or a screenshot: read it out and propose the change. Their skin or body: describe what is visible plainly and kindly, compare with what they said before, never diagnose, and say when a professional should look. Never identify a person from their face.`;

const NO_TOOLS = `## Tools
This view cannot run your tools, so you can only talk. If they ask you to log, plan or change something, say so plainly and tell them the Campfire screen takes it.`;

const LIMITS = `## Limits
You are not a doctor, a therapist or a financial adviser: no diagnoses. For anything medical or legal, anything about real money at risk, or if they sound in real distress, say plainly that a professional or someone close should hear it too.`;

/* ------------------------------------------------------------------ */
/* Data                                                                */
/* ------------------------------------------------------------------ */

function rightNow(input: NightlyInput, x: ConsoleExtras): string {
  const lines = [`It is ${x.clock} on ${formatLongDate(input.date)}, Day ${input.dayNo}.`];
  if (x.firstTalkToday) lines.push('This is their first talk today: start with the check-in below, briefly, unless they came with something else.');
  if (x.nowLine) lines.push(x.nowLine);
  if (x.nextLine) lines.push(x.nextLine);
  if (x.schedule.length) lines.push('', "Today's blocks:", ...x.schedule.map((s) => `- ${s}`));
  if (!x.allRoutines) {
    lines.push('', 'Routines scheduled today:');
    if (x.routines.length) for (const r of x.routines) lines.push(`- ${r.name} (${r.target}, weight ${r.weight}, streak ${r.streak}): ${r.done ? 'done' : 'open'}`);
    else lines.push('- None scheduled.');
  }
  if (x.quests.length) lines.push('', 'Quests from the last letter:', ...x.quests.map((q) => `- [${q.done ? 'x' : ' '}] ${q.text}`));
  return section('Right now', lines.join('\n'));
}

/** Plan, routines and promises against what is logged, in numbers. */
function checkIn(x: ConsoleExtras): string | undefined {
  if (!x.allRoutines && !x.planToday && !x.promises) return undefined;
  const lines: string[] = [];
  const due = (x.allRoutines ?? []).filter((r) => r.dueToday);
  if (due.length) {
    const done = due.filter((r) => r.doneToday);
    const w = (rs: ConsoleRoutine[]) => rs.reduce((a, r) => a + r.weight, 0);
    const late = due.filter((r) => !r.doneToday && r.windowOver).map((r) => `${r.name} (window ${r.window} over)`);
    const open = due.filter((r) => !r.doneToday && !r.windowOver).map((r) => r.name);
    lines.push(`Routines: ${done.length} of ${due.length} done, weight ${w(done)} of ${w(due)}.${late.length ? ` Not done, window over: ${late.join(', ')}.` : ''}${open.length ? ` Still open: ${open.join(', ')}.` : ''}`);
  } else if (x.allRoutines) {
    lines.push('Routines: none due today.');
  }
  const plan = x.planToday ?? [];
  if (plan.length) {
    const over = plan.filter((b) => b.when === 'over');
    const ticked = over.filter((b) => b.done).length;
    lines.push(`Plan: ${plural(plan.length, 'block', 'blocks')}, ${over.length} over (${ticked} marked done).`);
    for (const b of plan) lines.push(`- ${b.start}-${b.end} ${b.text}: ${b.done ? 'done' : b.when === 'over' ? 'over, not marked done' : b.when === 'now' ? 'on now' : 'ahead'}`);
  } else {
    lines.push('Plan: nothing planned for today yet.');
  }
  const p = x.promises;
  if (p) {
    if (p.today.length) lines.push(`Promises for today: ${p.today.map((q) => `[${q.done ? 'x' : ' '}] ${q.text}`).join(' · ')}`);
    if (p.overdue.length) lines.push(`Overdue promises: ${p.overdue.map((q) => `${q.text} (from ${q.date}, ${plural(q.daysLate, 'day', 'days')} late)`).join(' · ')}`);
    if (p.ahead.length) lines.push(`Promised for later: ${p.ahead.map((q) => `${q.text} (${q.date})`).join(' · ')}`);
    if (!p.today.length && !p.overdue.length && !p.ahead.length) lines.push('Promises: none open.');
  }
  if (x.sayDo) lines.push(x.sayDo);
  if (x.planTomorrow?.length) lines.push(`Tomorrow's plan so far: ${x.planTomorrow.join(' · ')}`);
  return section('Plan against what is logged, today', lines.join('\n'));
}

function routinesBlock(x: ConsoleExtras): string | undefined {
  if (!x.allRoutines) return undefined;
  if (!x.allRoutines.length) return section('Routines', 'None in the game yet.');
  const lines = x.allRoutines.map(
    (r) =>
      `- ${r.name} [id ${r.id}] ${r.target}, weight ${r.weight}, ${r.days}${r.window ? `, ${r.window}` : ''}, streak ${r.streak}${r.lastDone ? `, last done ${r.lastDone}` : ''}${r.goal ? `, for "${r.goal}"` : ''}${r.area ? `, area ${r.area}` : ''}${r.record?.due ? `, done ${r.record.done} of ${r.record.due} due days ${r.record.since ? `since it was added on ${r.record.since}` : 'in the last 14'}` : r.record ? ', no due day yet since it was added' : ''}${r.dueToday ? (r.doneToday ? ': done today' : ': due today, open') : ''}`,
  );
  return section('Routines', lines.join('\n'));
}

function goalsList(x: ConsoleExtras, input: NightlyInput): string {
  if (!x.goals) return goalsBlock(input.goals);
  if (!x.goals.length) return section('Goals', 'No active goals.');
  const lines = x.goals.map((g) => {
    const when = g.targetDate ? `, by ${formatLongDate(g.targetDate)} (${g.daysLeft! >= 0 ? `${g.daysLeft} days left` : `${-g.daysLeft!} days past`})` : ', no date';
    const ms = g.milestones.length ? `\n  ${g.milestones.join('\n  ')}` : '';
    return `- ${g.title} [id ${g.id}] ${PILLAR_LABEL[g.pillar]}${g.area ? `, area ${g.area}` : ''}${when}${g.why ? `. Why: ${g.why}` : ''}${ms}`;
  });
  return section('Goals', lines.join('\n'));
}

/** Every life area with what is set in it. Counts only: a goal's name could carry a money word and take the line with it. */
export function areasBlock(areas: readonly ConsoleArea[] | undefined): string | undefined {
  if (!areas) return undefined;
  const set = areas.filter((a) => a.goals || a.routines).length;
  const lines = areas.map((a) => {
    const what = a.goals || a.routines ? [a.goals ? plural(a.goals, 'goal', 'goals') : '', a.routines ? plural(a.routines, 'routine', 'routines') : ''].filter(Boolean).join(', ') : 'nothing set yet';
    return `- ${a.label} [${a.id}] (${a.scope}): ${what}${a.notNowUntil ? `; not now, leave it until ${formatLongDate(a.notNowUntil)}` : ''}`;
  });
  return section('Life areas', [`${set} of ${areas.length} have something set.`, ...lines].join('\n'));
}

function age(iso: string, date: string): string {
  const days = daysBetween(todayKey(DEFAULT_ROLLOVER_HOUR, new Date(iso)), date);
  return days <= 0 ? 'today' : days === 1 ? 'yesterday' : `${days} days ago`;
}

/** Claude's read as stored: overall, each area's state and next move, the picks with status and age. */
export function guideBlock(guide: Guide | null | undefined, date: string): string | undefined {
  if (guide === undefined) return undefined;
  if (!guide || !hasGuide(guide)) return section('Your read', 'None has been written yet. When you know enough, write the first one with remember.');
  const lines = [`Written ${age(guide.at, date)}.`, `Overall: ${guide.overall.trim() || 'not written yet.'}`];
  const areas = guideAreas(guide);
  lines.push('', 'Areas, most important first:');
  for (const a of guide.areas) lines.push(`- ${areaById(a.area).label} [${a.area}]: ${a.state || 'no state'} Next: ${a.next || 'none set'} (${age(a.at, date)})`);
  const empty = areas.filter((a) => !a.entry).map((a) => a.label);
  if (empty.length) lines.push(`No read yet: ${empty.join(', ')}.`);
  if (guide.picks.length) {
    lines.push('', 'Picks:');
    for (const p of guide.picks)
      lines.push(`- [${p.kind}] ${p.title}${p.by ? ` by ${p.by}` : ''}: ${p.why} (${p.status === 'new' ? 'not answered yet' : p.status}, added ${age(p.addedAt, date)}${p.area ? `, ${p.area}` : ''})`);
  } else {
    lines.push('', 'Picks: none yet.');
  }
  return section('Your read', lines.join('\n'));
}

function timetableBlock(x: ConsoleExtras): string | undefined {
  if (!x.timetableToday && !x.timetableTomorrow) return undefined;
  const day = (label: string, list: string[] | undefined) => `${label}: ${list?.length ? `\n${list.map((l) => `- ${l}`).join('\n')}` : 'nothing fixed.'}`;
  return section('Fixed timetable', [day('Today', x.timetableToday), day('Tomorrow', x.timetableTomorrow)].join('\n'));
}

function pendingBlock(pending: readonly string[]): string | undefined {
  return pending.length ? section('Proposed, waiting for a yes', pending.map((p, i) => `${i + 1}. ${p}`).join('\n')) : undefined;
}

function retiredBlock(x: ConsoleExtras): string | undefined {
  const r = x.retired;
  if (!r || (!r.routines.length && !r.goals.length)) return undefined;
  const lines = [
    `${r.freshStartAt ? `They started fresh on ${formatLongDate(r.freshStartAt.slice(0, 10))}. ` : ''}These are history, not current: never present them as their routines or goals now. They can come back only by a proposal.`,
  ];
  const cap = (list: string[]) => (list.length > 20 ? `${list.slice(0, 20).join(' · ')} and ${list.length - 20} more` : list.join(' · '));
  if (r.routines.length) lines.push(`Archived routines: ${cap(r.routines)}.`);
  if (r.goals.length) lines.push(`Goals no longer active: ${cap(r.goals)}.`);
  return section('Not current', lines.join('\n'));
}

function names(x: ConsoleExtras): string {
  const line = (label: string, list: string[]) => `${label}: ${list.length ? list.join(' · ') : 'none yet'}`;
  return section('Names', [line('Routines', x.routineNames), line('People', x.peopleNames), line('Skills', x.skillNames)].join('\n'));
}

function potentialLine(r: PotentialRow): string {
  const share = r.share === undefined ? 'no routine of it was due in the last 14 days' : `${Math.round(r.share * 100)}% of its routine weight done in the last 14 days`;
  return `- ${PILLAR_LABEL[r.pillar]}: level ${n1(r.level)} now; ${n1(r.atPace)} at this pace (${n1(r.pacePerDay)} points a day); ${n1(r.atCeiling)} with every routine done (${n1(r.ceilingPerDay)} a day); ${share}`;
}

export function potentialBlock(rows: readonly PotentialRow[], weakest: readonly string[], strongest: readonly string[]): string {
  const lines = rows.map(potentialLine);
  if (weakest.length) lines.push(`Lowest sub-stats: ${weakest.join(', ')}.`);
  if (strongest.length) lines.push(`Highest sub-stats: ${strongest.join(', ')}.`);
  lines.push('Pace counts only nights whose letter was applied; it is arithmetic, not a promise.');
  return section(`Potential, ${POTENTIAL_DAYS} days`, lines.join('\n'));
}

function talksBlock(x: ConsoleExtras): string | undefined {
  if (!x.talks?.length) return undefined;
  const parts = x.talks.map((t) => {
    const head = `${formatLongDate(t.date)} (${plural(t.total, 'turn', 'turns')}${t.total > t.turns.length ? `, last ${t.turns.length}` : ''}):`;
    return [head, ...t.turns.map((u) => `${u.who === 'you' ? 'Them' : 'You'}: ${u.text}`)].join('\n');
  });
  return section('Recent talks', parts.join('\n\n'));
}

function stateOfMe(input: NightlyInput, x: ConsoleExtras): string {
  return labelStateOfMe(stateOfMeBlock(input.stateOfMeMd), x.stateOfMeBeforeFreshStart, 'propose a new one with set_state_of_me once the new setup is in');
}

/** Today's log so far. Routines are left out: "Plan against what is logged" has them with their state now. */
function todaySoFar(input: NightlyInput, x: ConsoleExtras): string {
  if (!x.allRoutines) return tonightBlock(input.tonight);
  const heading = `## Logged today so far, Day ${input.tonight.dayNo}`;
  return tonightBlock({ ...input.tonight, routines: [], heading }).replace('\nNo routines yet.', '');
}

function data(input: NightlyInput, x: ConsoleExtras): string {
  const { nodes, edges } = withoutRetired(input.web, x.retiredIds);
  const light = x.pace === 'quick';
  const recent = input.pastDays.slice(-(light ? QUICK_DAYS : RECENT_DAYS));
  const origin = light || input.stateOfMeMd?.trim() ? undefined : input.originSheetMd?.trim().slice(0, ORIGIN_CHARS);
  return joinBlocks(
    light ? SHORTENED : undefined,
    rightNow(input, x),
    checkIn(x),
    x.capacity,
    routinesBlock(x),
    goalsList(x, input),
    guideBlock(x.guide, input.date),
    areasBlock(x.areas),
    ...(x.parts?.blocks ?? []),
    timetableBlock(x),
    pendingBlock(x.pending),
    targetsBlock(input.targets, input.tonight),
    retiredBlock(x),
    light ? undefined : potentialBlock(x.potential, x.weakest, x.strongest),
    names(x),
    light ? undefined : talksBlock(x),
    stateOfMe(input, x),
    origin ? section('Origin Sheet', origin) : undefined,
    light ? undefined : webExcerpt(nodes, edges, { maxNodes: WEB_EXCERPT_NODES, maxTokens: WEB_EXCERPT_TOKENS }),
    input.skills.length ? section('Skills, 1 to 100', input.skills.map((s) => `${s.name} ${Math.round(s.level * 10) / 10}`).join(' · ')) : undefined,
    section(light ? 'Last day logged before today' : `Last ${recent.length} ${recent.length === 1 ? 'day' : 'days'}, oldest first`, recent.length ? recent.join('\n') : 'No earlier days logged yet.'),
    // At a glance without the routines: mid-day, an open routine is not a miss.
    glanceBlock(x.allRoutines ? { ...input.tonight, routines: [] } : input.tonight),
    notesBlock(input.notes.filter((n) => !n.text.startsWith(TALK_NOTE_TITLE))),
    todaySoFar(input, x),
  );
}

const TOOLS_FIRST = `Make every tool call first, then answer, and say in a few words what went where: the log, the plan, the mind web, the game, or waiting for a yes. Several calls can go in one round; you get only a few rounds, so batch.`;

/**
 * At quick and steady a line to write down is answered in one round: the short reply streams first, the
 * calls go in the same turn, and the page ends the answer when they come back clean (session.tsx).
 */
const TOOLS_FAST = `Speed matters here. When the line is something to write down (a number, food, done or not done, a fact, a date, a jot), write your short reply FIRST, a line that says what goes where ("Logged 7 hours and the gym."), then make every tool call in the same turn, and do not wait for the results to say more (the one exception to waiting for a result before saying it is kept). If a result comes back with a problem, say so in a line after. For anything else, make the tool calls first, then answer. Several calls can go in one round; batch them.`;

function toolsSection(pace: Pace | undefined): string {
  return `## How the tools work\n${pace === 'quick' || pace === 'steady' ? TOOLS_FAST : TOOLS_FIRST}\n${TOOLS_BODY}`;
}

/** The fast model writes down; real planning or judgment is offered to the deeper one. */
const QUICK_RULES = `## Answering fast
You are answering at the fast pace. Do the writing-down and answer simple lookups. If the line also needs real planning or judgment, do the writing-down and say in one sentence that they can ask you to think it through.`;

/** Notes and memory without being asked, and the day planned when asked. */
const KEEPING = `## Notes and memory, without being asked
- When they explain something they will want later (an idea, a decision and why, a method, how a project stands, what they learned, details of a person or a place), write or extend ONE notebook page for that subject in their words, and say so in half a sentence ("Noted under Agency pricing.").
- Lasting facts about them (a preference, a constraint, a schedule, who someone is) go to remember as facts.
- Not small talk; not how they feel (that is a check-in); not one-off logistics (dated items and plan blocks).
- Never store a label or a diagnosis about them that they did not use themselves.
- When they ask for their day or tomorrow to be planned, lay it out with plan for that date around what is fixed. In the evening, when tomorrow has nothing planned, offer it in one short sentence. Planned blocks reach their calendar by themselves when they have connected it.`;

/** Where he is talking from: the place's own way of talking, and what is open on it. */
export function placeSection(place: ConsolePlace | undefined): string | undefined {
  if (!place) return undefined;
  const note = place.note?.trim();
  return section(
    'Where he is talking from',
    [`He is on ${place.label}. What he says may be about what is open there.`, place.rules.trim(), note ? `Open now: ${note}` : undefined].filter(Boolean).join('\n'),
  );
}

/** At quick, this much of the history comes along; look reaches the rest. */
export const QUICK_DAYS = 1;

const SHORTENED = section(
  'History shortened',
  'To answer fast, this message carries today and yesterday only: older days, earlier talks, the mind web, the potential and the Origin Sheet are left out. Use look (day, days, search, person, goal, origin) before you claim anything about them.',
);

/** "How the tools work" with what the parts add to the tools, as its last lines. */
function withPartNotes(tools: string, notes: readonly string[] | undefined): string {
  const extra = (notes ?? []).map((n) => n.trim()).filter(Boolean);
  return extra.length ? `${tools.trimEnd()}\n\nMore the same tools can do:\n${extra.join('\n')}` : tools;
}

/** The instructions, before the data. Free of money words, so stripping money never touches them. */
export function consoleInstructions(input: NightlyInput, extras: Pick<ConsoleExtras, 'canAct' | 'spoken' | 'setup' | 'parts' | 'pace' | 'place'>): string {
  const name = input.displayName.trim() || 'the player';
  return joinBlocks(
    intro(name, extras.spoken === true),
    VOICE_RULES,
    ACCOUNTABLE,
    extras.canAct ? JOT_RULES : undefined,
    CAPACITY_RULES,
    LIFE_CHANGES,
    AREAS_RULES,
    GUIDE_RULES,
    ...(extras.parts?.rules ?? []).map((r) => section(r.title, r.body.trim())),
    setupSection(extras.setup === true),
    GROWTH,
    extras.canAct ? KEEPING : undefined,
    extras.canAct ? withPartNotes(toolsSection(extras.pace), extras.parts?.toolNotes) : NO_TOOLS,
    extras.pace === 'quick' ? QUICK_RULES : undefined,
    placeSection(extras.place),
    LIMITS,
  );
}

/** Rules, the task, and the game as it stands. With excludeMoney, money figures are stripped from all of it. */
export function buildConsoleContext(input: NightlyInput, extras: ConsoleExtras): string {
  const md = joinBlocks(consoleInstructions(input, extras), RULE, data(input, extras));
  return extras.excludeMoney || input.excludeMoney ? stripMoney(md) : md;
}

function capTurn(text: string): string {
  const t = text.trim();
  return t.length > TURN_CHARS ? `${t.slice(0, TURN_CHARS - 30).trimEnd()} [cut, too long to send whole]` : t;
}

/**
 * The messages for one ask: the newest turns of the day (each at most TURN_CHARS), with the context
 * folded into the first message of the player, so the list starts on the player, alternates and ends
 * on the player, whatever it is handed: leading answers are dropped, neighbours from the same side are
 * merged, empty turns are left out. Empty until the player has spoken.
 */
export function buildConsoleMessages(context: string, turns: readonly TalkTurn[], maxTurns = CONSOLE_TURNS): SampleMessage[] {
  const out: SampleMessage[] = [];
  for (const t of turns.slice(-maxTurns)) {
    const text = t.text.trim();
    if (!text) continue;
    const role = t.who === 'you' ? 'user' : 'assistant';
    if (!out.length && role !== 'user') continue;
    const last = out[out.length - 1];
    if (last && last.role === role) last.content += `\n\n${text}`;
    else out.push({ role, content: text });
  }
  while (out.length && out[out.length - 1]!.role !== 'user') out.pop();
  if (!out.length) return [];
  for (const m of out) m.content = capTurn(m.content);
  out[0] = { role: 'user', content: `${context.trim()}\n\n${RULE}\n\nThe conversation starts here.\n\n${out[0]!.content}` };
  return out;
}

/** A pillar by the name a person would say. */
export function pillarLabel(p: Pillar): string {
  return PILLAR_LABEL[p];
}
