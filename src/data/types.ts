/**
 * Chronicle data model. Mirrors the Prisma schema in the spec so the same shapes can later
 * sync to Postgres. Every row has an id, createdAt and updatedAt (ISO strings).
 */

export type Pillar = 'BODY' | 'SKIN' | 'MIND' | 'WORK' | 'DOPAMINE';
export const PILLARS: readonly Pillar[] = ['BODY', 'SKIN', 'MIND', 'WORK', 'DOPAMINE'] as const;

export const PILLAR_LABEL: Record<Pillar, string> = {
  BODY: 'Body',
  SKIN: 'Skin',
  MIND: 'Mind',
  WORK: 'Work',
  DOPAMINE: 'Dopamine',
};

/** The four sub-stats under each pillar. Order matters: it is the display order. */
export const SUBSTATS: Record<Pillar, readonly [string, string, string, string]> = {
  BODY: ['Strength', 'Endurance', 'Recovery', 'Nutrition'],
  SKIN: ['Routine', 'Protection', 'Progress', 'Grooming'],
  MIND: ['Calm', 'Connection', 'Learning', 'Reflection'],
  WORK: ['Focus', 'Output', 'Craft', 'Academics'],
  DOPAMINE: ['Attention', 'Restraint', 'Presence', 'Joy'],
};

export function pillarFromLabel(label: string): Pillar | undefined {
  const key = label.trim().toUpperCase();
  return (PILLARS as readonly string[]).includes(key) ? (key as Pillar) : undefined;
}

export interface Base {
  id: string;
  createdAt: string;
  updatedAt: string;
}

/* ---------------------------------- profile --------------------------------- */

export interface Settings {
  /** Nightly prompt also includes the last 90 day logs and the Origin Sheet. */
  deepMode: boolean;
  /** Strip money figures from anything sent to Claude. */
  excludeMoney: boolean;
  /** Hour (0-23) at which the game day rolls over. 4 = a 1 AM log counts as the night before. */
  rolloverHour: number;
  /** Optional Anthropic API key for one-tap nights. Stored locally only. */
  apiKey?: string;
  /** Model ids per prompt kind when the API key path is used. */
  models: { nightly: string; weekly: string; deep: string };
  reminders: { morning: string; night: string };
  /** Show seeded demo content. Cleared by "Start my own game". */
  demo: boolean;
  /** Daily targets the intake view and Claude measure the day against. All optional. */
  targets?: { kcal?: number; proteinG?: number; carbsG?: number; fatG?: number; waterL?: number; steps?: number; sleepHours?: number; screenMin?: number };
  /**
   * Sending the schedule to his calendar (the claude.ai build, through his Google Calendar connector).
   * Optional: off while undefined. `what` says which things are mirrored; each defaults as the calendar
   * feature decides.
   */
  calendar?: { on: boolean; calendarId?: string; calendarName?: string; what?: { plan?: boolean; dated?: boolean; routines?: boolean; classes?: boolean }; alertMin?: number };
  /** What he means to spend in a month, in rupees (the Money screen). Optional: no budget while undefined. */
  monthBudget?: number;
  /**
   * Blunt mode (`src/features/coach/`): a missed daily check is called out plainly, in the words he asked
   * for. Optional: off while undefined.
   */
  blunt?: boolean;
  /** His own daily targets for micronutrients, where they differ from the label daily values. Optional. */
  microTargets?: Micros;
  /**
   * The copy of the game in his Google Drive (`src/features/backup/`, the claude.ai build only): when the
   * last copy was made and how big it was, and whether to remind him when it is older than 7 days.
   * Optional: never copied and no reminder while undefined.
   */
  driveBackup?: { lastAt?: string; lastBytes?: number; remind?: boolean };
  /**
   * The cut (`src/features/cut/`): a target weight and date, and where it started. Optional: no target
   * while undefined; every key inside is optional too.
   */
  cut?: { targetKg?: number; byDate?: string; startKg?: number; startDate?: string };
}

export const DEFAULT_SETTINGS: Settings = {
  deepMode: false,
  excludeMoney: false,
  rolloverHour: 4,
  models: { nightly: 'claude-haiku-4-5', weekly: 'claude-sonnet-4-5', deep: 'claude-sonnet-4-5' },
  reminders: { morning: '06:30', night: '22:00' },
  demo: false,
};

export interface Profile extends Base {
  id: 'me';
  displayName: string;
  /** ISO timestamp of the first game day. Day numbers count from here. */
  startedAt: string;
  originSheetMd?: string;
  stateOfMeMd?: string;
  stateOfMeAt?: string;
  /**
   * When the player last started fresh (every routine archived, every active goal parked). Optional:
   * games that never did have none. A State of Me older than this describes the old setup.
   */
  freshStartAt?: string;
  onboardedAt?: string;
  /** Wizard progress so the 118 questions can be resumed. */
  onboardingStep?: number;
  onboardingAnswers?: Record<string, OnboardingAnswer>;
  settings: Settings;
  /**
   * Claude's own read of the player's life (src/lib/game/guide.ts): where each life area stands, the next
   * move in each, and its recommendations. Written by the console's `remember` tool. Optional: old games have none.
   */
  guide?: Guide;
}

/** What a recommendation is. */
export const GUIDE_PICK_KINDS = ['book', 'supplement', 'training', 'study', 'earning', 'habit', 'tool', 'other'] as const;
export type GuidePickKind = (typeof GUIDE_PICK_KINDS)[number];
export type GuidePickStatus = 'new' | 'kept' | 'dismissed';

/** One specific recommendation of Claude's. A dismissed pick stays, so it is never made again. */
export interface GuidePick {
  id: string;
  kind: GuidePickKind;
  title: string;
  /** The author of a book, the maker of a tool. */
  by?: string;
  why: string;
  area?: AreaId;
  /** ISO timestamp. */
  addedAt: string;
  status: GuidePickStatus;
}

/** Where one life area stands and the one next move in it. */
export interface GuideArea {
  area: AreaId;
  state: string;
  next: string;
  /** ISO timestamp it was last written. */
  at: string;
}

/** Claude's read of the player's life. `areas` is kept most important first. */
export interface Guide {
  overall: string;
  areas: GuideArea[];
  picks: GuidePick[];
  /** ISO timestamp it was last written. */
  at: string;
}

export type OnboardingAnswer = string | number | string[] | null;

/* ---------------------------------- game state ------------------------------- */

export interface PillarState extends Base {
  pillar: Pillar;
  /** Accumulated points. Level is derived: 10 × log2(1 + points / 50). */
  points: number;
}

export interface SubStatState extends Base {
  pillar: Pillar;
  name: string;
  points: number;
}

/* ---------------------------------- routines --------------------------------- */

/**
 * The areas of a life the game covers (src/lib/game/areas.ts). Wider than the pillars: money, people, home and
 * direction have no pillar of their own. Stored on goals and routines as an optional `area`; rows without one
 * derive it from their pillar and sub-stat, so old rows need no migration.
 */
export const AREA_IDS = ['body', 'looks', 'mind', 'learning', 'work', 'money', 'people', 'fun', 'attention', 'home', 'direction'] as const;
export type AreaId = (typeof AREA_IDS)[number];

export interface Routine extends Base {
  name: string;
  pillar: Pillar;
  /** The life area, when it is not the one its pillar and sub-stat give. Optional: old rows have none. */
  area?: AreaId;
  /** One of SUBSTATS[pillar]. */
  subStat: string;
  /** 1-5. */
  weight: number;
  /** Weekdays it applies, 0 = Sunday … 6 = Saturday. */
  days: number[];
  /** Optional time window shown as a hint, e.g. "05:30-07:00". */
  window?: string;
  /** Real upside line shown on the routine, e.g. "keeps the marathon plan on track". */
  upside: string;
  /** Real cost line, e.g. "each miss adds about 4 days to the sub-4 date". */
  cost: string;
  goalId?: string;
  streak: number;
  /** Shields left this week and which week that count belongs to. */
  shields: number;
  shieldWeek?: string;
  lastDoneDate?: string;
  archived: boolean;
  /**
   * When it was archived. Optional: routines archived before this field existed (or from the editor)
   * have none; readers then treat the routine as live through its last log.
   */
  archivedAt?: string;
  sortOrder: number;
}

export interface RoutineLog extends Base {
  routineId: string;
  /** Day key. */
  date: string;
  done: boolean;
  shielded: boolean;
  note?: string;
}

/* ---------------------------------- goals ------------------------------------ */

export type GoalStatus = 'active' | 'done' | 'paused';

export interface Goal extends Base {
  pillar: Pillar;
  /** The life area, when it is not the one its pillar gives. Optional: old rows have none. */
  area?: AreaId;
  title: string;
  why: string;
  targetDate?: string;
  status: GoalStatus;
  /** Title of the notebook page that holds how this goal is pursued (the method, the protocol). */
  page?: string;
  /** Name of the tracker that measures it. */
  tracker?: string;
}

export interface Milestone extends Base {
  goalId: string;
  title: string;
  metricName?: string;
  target?: number;
  current?: number;
  unit?: string;
  dueDate?: string;
  doneAt?: string;
  /**
   * Day key this milestone starts on. A milestone with a start is a STAGE: a stretch of days with one
   * focus, ending on `dueDate`. A goal with stages is a program; its stages run in order of `from`.
   */
  from?: string;
  /** What the stage asks of him, in one line. */
  focus?: string;
}

export interface VisionItem extends Base {
  title: string;
  imageDataUrl?: string;
  /** What it would do for me. */
  gives: string;
  /** What it costs in routines. */
  habitCost: string;
  goalId?: string;
  unlockedAt?: string;
}

/* ---------------------------------- days ------------------------------------- */

export interface Quest {
  id: string;
  pillar?: Pillar;
  text: string;
  reward?: string;
  done: boolean;
  /**
   * 'talk': a promise the player made out loud to the console, kept on the day it is due. Optional:
   * letter, weekly and monthly quests have none. A nightly reply keeps these when it rewrites the day's quests.
   */
  by?: 'talk';
}

export interface StatDelta {
  /** "Body", "Body/Endurance", or a skill name like "Running". */
  target: string;
  delta?: number;
  from?: number;
  to?: number;
}

export interface DayLog extends Base {
  /** Day key, unique. */
  date: string;
  weightKg?: number;
  mood?: number;
  energy?: number;
  sleepHours?: number;
  screenMin?: number;
  urgesResisted: number;
  scrollSessions: number;
  phoneFreeEvening?: boolean;
  feltLine?: string;
  /** Rotating-question answers keyed by question id. */
  answers?: Record<string, string>;
  /** Lesson applied today: book id + free text. */
  lessonBookId?: string;
  lessonApplied?: string;
  /** Exactly what was sent to Claude. */
  compiledMd?: string;
  promptId?: string;
  /** Set when "Send tonight's log" was pressed: the night is closed, routine deltas computed. */
  closedAt?: string;
  sentAt?: string;
  repliedAt?: string;
  /** Deltas the app computed from routines (Σ done − 0.5 × Σ skipped, floor −5 per pillar). */
  routineStats?: StatDelta[];
  /** When routineStats + stats were applied to the pillars, so a re-paste can revert and re-apply. */
  statsAppliedAt?: string;
  /** Parsed sections of the reply. */
  briefMd?: string;
  affirmations: string[];
  quests: Quest[];
  stats: StatDelta[];
  warnings: string[];
  insights: string[];
  lessonMd?: string;
  /** Sections the parser did not recognise, kept verbatim. */
  extraSections?: { title: string; body: string }[];
  /** Raw reply kept when parsing failed, so nothing is lost. */
  rawDraft?: string;
  /* More of today. All optional: days logged before these existed simply have none. */
  waterL?: number;
  steps?: number;
  workoutType?: string;
  workoutMin?: number;
  caffeineCups?: number;
  alcoholDrinks?: number;
  deepWorkHours?: number;
  topWin?: string;
  /** 1-5. */
  stress?: number;
  gratitude?: string;
  /** ## SUMMARY of the reply: a short recap of the day. */
  summaryMd?: string;
  /** ## ROUTINE of the reply: at most one suggested routine, until the player adds or dismisses it. */
  routineSuggestion?: RoutineDraft & { status: 'open' | 'added' | 'dismissed' };
  /** ## RIGHT and ## BETTER of the reply: what the day did well and what to change. Shown first thing in the morning. */
  review?: { right: string[]; better: string[] };
  /** ## FOOD of the reply: intake notes for the day. */
  foodNotes?: { good: string[]; better: string[] };
  /** ## RANT of the reply: Claude's answer to that night's rant note(s). */
  rantReplyMd?: string;
  /** ## PLAN of the reply, stored on the day it is for: Claude's time blocks for that day. */
  plan?: PlanBlock[];
  /** Review cards graded that day, by grade (one small object per day). Recall = (hard + good + easy) / all. */
  cardsReviewed?: { again: number; hard: number; good: number; easy: number };
  /**
   * The numbers an Apple Health line wrote on this day (`src/features/health/apply.ts`), by field. A field
   * whose value still equals this came from Health and a later line may replace it; one that differs is his
   * own and is never written over. Absent on days Health never touched.
   */
  fromHealth?: { steps?: number; sleepHours?: number; weightKg?: number; workoutMin?: number };
  /**
   * Supplements ticked on the Daily check tile or by the console (`src/features/coach/`), when no routine
   * named for them exists. Optional: absent on days nothing was ticked; readers treat undefined as not taken.
   */
  checks?: { suppAm?: boolean; suppPm?: boolean };
  /**
   * Bed and wake time, 'HH:MM', of the night that ENDED on this day's morning (`src/features/coach/sleep.ts`).
   * Optional: absent until he says or types them. When both are known and `sleepHours` was not his own number,
   * `sleepHours` is filled from them.
   */
  bedAt?: string;
  wakeAt?: string;
}

/** One block of a day Claude planned (or the player edited). Times are 'HH:MM', 24-hour. */
export interface PlanBlock {
  id: string;
  start: string;
  end: string;
  text: string;
  pillar?: Pillar;
  done?: boolean;
}

/* ---------------------------------- notes ------------------------------------ */

/**
 * Free text the player drops in during the day. `rant` is the rant box (Claude answers it at night);
 * `life` is the midday feed ("what is going on"). Both go into the nightly prompt for that day.
 */
export interface Note extends Base {
  date: string;
  /** ISO time it was written. */
  at: string;
  kind: 'rant' | 'life';
  text: string;
}

/* ---------------------------------- timetable -------------------------------- */

export type TimetableKind = 'class' | 'lab' | 'break' | 'minor';

/** A fixed weekly slot (classes, labs, breaks). day: 0 = Sunday. Times 'HH:MM'. */
export interface TimetableEntry extends Base {
  day: number;
  start: string;
  end: string;
  title: string;
  kind: TimetableKind;
  room?: string;
  teacher?: string;
  code?: string;
  /** First and last day keys the entry is in force; open-ended when missing. */
  from?: string;
  to?: string;
}

/* ---------------------------------- mind web --------------------------------- */

export type WebNodeType = 'person' | 'goal' | 'routine' | 'book' | 'skill' | 'place' | 'topic' | 'event' | 'habit';

/**
 * A node of the mind web: everything the game master has learned about one thing in the player's
 * life, written by Claude from the logs and kept across nights. `refId` links a node to the row it
 * mirrors (a Person, Goal, Routine, Book or Skill) so the two never drift apart.
 */
export interface WebNode extends Base {
  type: WebNodeType;
  label: string;
  refId?: string;
  /** Claude's running summary, rewritten as it learns more. */
  summaryMd: string;
  /** Dated facts, newest last: { date, text }. */
  facts: { date: string; text: string }[];
  firstSeen: string;
  lastSeen: string;
  mentions: number;
  /** 1-5, how much this shapes the player's life right now. */
  importance: number;
}

/** A relation between two nodes, in Claude's words ("mentor of", "blocks", "helps with"). */
export interface WebEdge extends Base {
  from: string;
  to: string;
  relation: string;
  note?: string;
  /** 1-5. */
  weight: number;
  firstSeen: string;
  lastSeen: string;
}

/** A routine proposed by Claude, before it is in the game. */
export interface RoutineDraft {
  name: string;
  pillar: Pillar;
  subStat: string;
  weight: number;
  /** 0 = Sunday. Empty = every day. */
  days: number[];
  window?: string;
  upside: string;
  cost: string;
}

export interface StarredAffirmation extends Base {
  text: string;
  date: string;
}

/* -------------------------------- goal notes --------------------------------- */

export const GOAL_NOTE_KINDS = ['do', 'dont', 'advice'] as const;
export type GoalNoteKind = (typeof GOAL_NOTE_KINDS)[number];

/**
 * One line settled about a goal: something to do, something not to do, or a recommendation from Claude.
 * Its own row (never an array on the goal), so two devices adding lines never lose one.
 */
export interface GoalNote extends Base {
  goalId: string;
  kind: GoalNoteKind;
  text: string;
  /** Whose line it is: his own rule, or Claude's recommendation. */
  from?: 'you' | 'claude';
  /** Day key it was settled or recommended on. */
  date: string;
  /** ISO time it was closed: a recommendation taken or dropped, a rule retired. Open while undefined. */
  closedAt?: string;
  outcome?: 'done' | 'dropped';
}

/* --------------------------------- check-ins --------------------------------- */

/**
 * One check-in on how he is: a mood from 1 to 5, the feelings he named, and a line about what is behind
 * it. Several a day. His own words only: never a label or a diagnosis he did not use.
 */
export interface Checkin extends Base {
  /** Day key (the game day). */
  date: string;
  /** ISO time it was made. */
  at: string;
  /** 1 (very low) to 5 (very good). */
  mood: number;
  /** 1 to 5. */
  energy?: number;
  /** The feelings he named, in his words, lower case, at most six. */
  feelings?: string[];
  /** What is behind it, in his words. */
  note?: string;
  /** Tapped on the screen, or written by Claude from what he said. */
  by?: 'you' | 'claude';
}

/* ------------------------------ calendar links ------------------------------- */

/** One event Chronicle put on his calendar, and the thing of the game it mirrors. */
export interface CalendarLink extends Base {
  /** What it mirrors, unique: 'plan:<day>:<block id>', 'dated:<id>', 'routine:<id>:<day>', 'class:<id>:<day>'. */
  key: string;
  /** Day key of the event. */
  date: string;
  /** The calendar's own id of the event; undefined until a create is confirmed. */
  eventId?: string;
  calendarId?: string;
  /** A fingerprint of what was sent, so an unchanged thing is not sent again. */
  sent: string;
  /** The last write may or may not have happened: the next pass checks the calendar before writing again. */
  unsure?: boolean;
  /** Where the event starts, local wall-clock ISO with no offset ('2026-11-29T07:00:00'). Optional: older rows have none. */
  start?: string;
}

/* ------------------------------ round 10: assistant --------------------------- */

/** A thing to do with no clock time: an errand, a call, "someday". Dated things stay in `dated`. */
export interface Todo extends Base {
  text: string;
  /** Optional day key it should be done by. */
  due?: string;
  /** A short list name in his words ('errands', 'college', 'carecay'), lower case. */
  list?: string;
  /** 1 (must) to 3 (whenever). Absent means 2. */
  priority?: number;
  doneAt?: string;
  /** Typed on the screen, or written by Claude from what he said. */
  by?: 'you' | 'claude';
  note?: string;
}

/** A subject he studies for: a college course or an exam. */
export interface StudySubject extends Base {
  name: string;
  /** Course code or short tag ('MEC305'). */
  code?: string;
  /** Day key of its exam, and the time as 'HH:MM'. */
  examDate?: string;
  examTime?: string;
  /** Hidden from the main list once it is over. */
  archivedAt?: string;
  note?: string;
  sortOrder?: number;
  /** Minutes he logged on the subject as a whole, not on one topic. */
  minutes?: number;
  /** Day key he last logged work on it as a whole. */
  lastOn?: string;
}

/** One unit or topic of a subject, with how far he is. */
export interface StudyTopic extends Base {
  subjectId: string;
  name: string;
  /** 0 not started, 1 read once, 2 revised, 3 exam ready. */
  level: number;
  /** Minutes he logged on it in total. */
  minutes?: number;
  /** Day key he last touched it. */
  lastOn?: string;
  sortOrder?: number;
}

/** Money that went out or came in, as he said it. Left out of prompts and the digest when `excludeMoney`. */
export interface Spend extends Base {
  /** Day key (the game day). */
  date: string;
  /** In rupees, positive. */
  amount: number;
  kind: 'out' | 'in';
  /** In his words, lower case ('food', 'fuel', 'gym', 'salary'). */
  category?: string;
  text?: string;
  by?: 'you' | 'claude';
}

/* ------------------------------ round 14: work -------------------------------- */

/** A piece of work he runs: a client build, a venture, a college project. */
export interface Project extends Base {
  name: string;
  /** Who it is for, in his words ('Carecay', 'Bloomsberg', 'college'). */
  client?: string;
  /** Absent means active. */
  status?: 'active' | 'paused' | 'done';
  /** Day key it is due. */
  dueDate?: string;
  /** Where its code or page lives (a repository or site address), shown as a link only. */
  link?: string;
  /** Its GitHub repository as 'owner/name', when pushes to it are filed here (`pushes`). Optional. */
  repo?: string;
  /** What "done" means, one line. */
  outcome?: string;
  note?: string;
  archivedAt?: string;
  sortOrder?: number;
}

/** Time he put into a project on a day. */
export interface WorkSession extends Base {
  projectId: string;
  /** Day key (the game day). */
  date: string;
  minutes: number;
  /** What got done, in his words. */
  text?: string;
  by?: 'you' | 'claude';
}

/**
 * One day of commits pushed to a project's repository: how many and what they say. Written from outside
 * the page (a line in the inbox, read from GitHub by a scheduled task), one row per repository and day;
 * a later line for the same day replaces it. What was built, never hours.
 */
export interface Push extends Base {
  projectId: string;
  /** 'owner/name', as GitHub writes it. */
  repo: string;
  /** Day key (the game day). */
  date: string;
  commits: number;
  /** The commit subjects of the day, joined; cut to fit. */
  text?: string;
}

/* ---------------------------------- food ------------------------------------- */

/** The micronutrients that are followed. Units and reference amounts live in `src/lib/intake/micros.ts`. */
export type MicroId =
  | 'fiber' | 'sodium' | 'potassium' | 'calcium' | 'iron' | 'magnesium' | 'zinc' | 'selenium' | 'iodine'
  | 'vita' | 'vitc' | 'vitd' | 'vite' | 'vitk' | 'b1' | 'b2' | 'b3' | 'b6' | 'folate' | 'b12' | 'omega3';

/** Amounts by nutrient, each in that nutrient's own unit (g, mg or mcg). Only what is known. */
export type Micros = Partial<Record<MicroId, number>>;

/** One portion: its weight, energy and macros. Any part can be unknown. */
export interface Nutrition {
  grams?: number;
  kcal?: number;
  proteinG?: number;
  carbsG?: number;
  fatG?: number;
  /** Micronutrients of this portion, an estimate like the macros. Optional: older portions have none. */
  micros?: Micros;
}

/**
 * A supplement he takes: what one dose holds and with which daily supplement check it goes (morning,
 * night, or both). Its micros count on a day when that check is ticked, from the day the row was made
 * until it is archived. Never deleted: archived, so past days keep what they held.
 */
export interface Supplement extends Base {
  name: string;
  slot: 'am' | 'pm' | 'both';
  /** The dose in his words: "1 tablet", "2 g". */
  dose?: string;
  micros?: Micros;
  archivedAt?: string;
}

/** Where a portion's numbers came from: Claude's estimate, or typed by the player (never overwritten). */
export type NutritionSource = 'claude' | 'you';

/** A saved meal. `nutrition` is its usual portion, reused the next time it is logged. */
export interface Food extends Base {
  name: string;
  tags: string[];
  nutrition?: Nutrition;
  nutritionFrom?: NutritionSource;
  /** How many pieces the usual portion is ("1 banana"), so a logged count can scale it. */
  count?: number;
}

export type MealSlot = 'breakfast' | 'lunch' | 'dinner' | 'snack';

export interface Meal extends Base {
  date: string;
  slot: MealSlot;
  foodId: string;
  /** 1-5, how you felt after. */
  feltAfter?: number;
  /** This portion. Copied from the saved meal when logged, filled in by Claude's ## MEALS otherwise. */
  nutrition?: Nutrition;
  nutritionFrom?: NutritionSource;
  /** How many pieces, for "2 bananas". Grams, when known, stay in `nutrition.grams`. */
  count?: number;
}

/* ------------------------------- progress photos ----------------------------- */

export type PhotoAngle = 'front' | 'side' | 'back';

/**
 * A progress photo. This row syncs with the game; the image itself lives in `photoBlobs` on each
 * device and as its own file at `path` in the sync repo (data/photoSync.ts).
 */
export interface Photo extends Base {
  date: string;
  angle: PhotoAngle;
  /** The weight logged that day, kept with the photo. */
  weightKg?: number;
  width: number;
  height: number;
  /** Where the image sits in the sync repo, e.g. photos/2026-10-20-front-k3x9.jpg. */
  path: string;
}

/**
 * The image of a Photo on this device, as raw JPEG bytes (an ArrayBuffer stores reliably in every
 * IndexedDB, unlike a Blob on older iOS). Never in backups or the JSON sync.
 */
export interface PhotoBlob {
  id: string;
  bytes: ArrayBuffer;
  type: string;
}

/* ---------------------------------- skills ----------------------------------- */

export interface Skill extends Base {
  name: string;
  pillar: Pillar;
  /** 1-100. */
  level: number;
  hours: number;
  goal?: string;
  /** Next unlocks written by Claude. */
  milestones: string[];
  lastAssessedAt?: string;
  sortOrder: number;
}

export interface Achievement extends Base {
  skillId: string;
  date: string;
  text: string;
  value?: number;
  unit?: string;
}

export interface Assessment extends Base {
  skillId: string;
  level: number;
  percentileGeneral?: number;
  percentilePractitioners?: number;
  reasoning: string;
  promptId?: string;
}

/* ---------------------------------- people ----------------------------------- */

export type Circle = 'family' | 'close' | 'partner' | 'client' | 'college' | 'gym' | 'other';
export const CIRCLES: readonly Circle[] = ['family', 'close', 'partner', 'client', 'college', 'gym', 'other'];

export interface Person extends Base {
  name: string;
  circle: Circle;
  /** 1-5. */
  closeness: number;
  wantCloser: boolean;
  lastContact?: string;
  contactEveryDays: number;
  notes?: string;
}

export interface Contact extends Base {
  personId: string;
  date: string;
  kind: 'call' | 'meet' | 'text' | 'other';
  note?: string;
}

/* ---------------------------------- books ------------------------------------ */

export type BookStatus = 'reading' | 'done' | 'wishlist';

export interface Book extends Base {
  title: string;
  author?: string;
  status: BookStatus;
}

export interface Lesson extends Base {
  bookId: string;
  text: string;
  appliedCount: number;
  lastApplied?: string;
}

/* ---------------------------------- lore & prompts --------------------------- */

export type LoreItemType = 'skill' | 'person' | 'goal' | 'book' | 'vision' | 'self';

export interface Lore extends Base {
  itemType: LoreItemType;
  itemId: string;
  text: string;
  structuredMd?: string;
  promptId?: string;
}

export type PromptKind = 'origin' | 'nightly' | 'weekly' | 'monthly' | 'skill_rank' | 'lore' | 'deep';

export interface Prompt extends Base {
  kind: PromptKind;
  /** Suggested model name shown to the user, e.g. "Haiku". */
  model: string;
  promptMd: string;
  replyMd?: string;
  parsedOk?: boolean;
  tokensEst: number;
  sentAt: string;
  repliedAt?: string;
  /** Day key or item id this prompt belongs to. */
  subject?: string;
}

export interface Digest extends Base {
  kind: 'weekly' | 'monthly';
  periodStart: string;
  periodEnd: string;
  md: string;
  promptId?: string;
  /**
   * Weekly only, optional: the boss Claude set for the seven days after the period (lib/game/boss.ts).
   * Older digests and replies without ## BOSS have none.
   */
  boss?: {
    name: string;
    pillar: Pillar;
    /** Starting HP. Each weak-to routine logged done in [start, end] deals its weight. */
    hp: number;
    /** As Claude named them; routineId when the name matched one of the player's routines. */
    weakTo: { name: string; routineId?: string }[];
    reward: string;
    taunt: string;
    /** First and last day keys of the boss's week. */
    start: string;
    end: string;
  };
}

/* --------------------------------- coming up -------------------------------- */

export const DATED_KINDS = ['exam', 'deadline', 'event', 'bill', 'follow-up', 'other'] as const;
export type DatedKind = (typeof DATED_KINDS)[number];

/**
 * Something with a date that is not a routine and not a step of a goal: an exam, a client
 * deliverable, a meeting, a bill, a follow-up. Each is its own row, so two devices never write over
 * each other's items, and nothing ages out: it stays until it is done or dropped.
 */
export interface DatedItem extends Base {
  text: string;
  kind: DatedKind;
  /** Day key, 'YYYY-MM-DD'. */
  date: string;
  /** 'HH:MM' when it has a clock time. */
  time?: string;
  /** Hours of work it still needs, when it has a size. */
  hoursLeft?: number;
  area?: AreaId;
  /** Who it is with or for, by name. */
  person?: string;
  doneAt?: string;
  droppedAt?: string;
}

/* --------------------------------- notebook --------------------------------- */

/**
 * A page in the notebook: a plan, a protocol or a set of facts that is kept current over weeks
 * (a training program, a supplement stack, a study plan, a money plan, a client list). Claude writes
 * and rewrites pages through the talk; the player can read and edit every one.
 */
export interface Page extends Base {
  title: string;
  /** Markdown. */
  body: string;
  /** One line saying what the page holds: shown in lists, and given to Claude beside the title. */
  summary?: string;
  area?: AreaId;
  /** Who wrote the version that is stored. */
  by: 'claude' | 'you';
  /**
   * When the text (title or body) was last written. Pinning or putting away moves `updatedAt` (for sync)
   * but not this. Optional: older rows have none, and readers fall back to `updatedAt`.
   */
  writtenAt?: string;
  pinned?: boolean;
  /** Set when the page is put away. Archived pages keep their text and can be brought back. */
  archivedAt?: string;
}

/* --------------------------------- trackers --------------------------------- */

/** Anything with a number that is worth following over time: a lift, a pace, money earned, a mock score. */
export interface Tracker extends Base {
  name: string;
  unit?: string;
  area?: AreaId;
  /** Which way is better, when one is. */
  better?: 'up' | 'down';
  target?: number;
  /** Day key the target is wanted by, when there is one: it turns the trend into a pace. */
  targetDate?: string;
  archivedAt?: string;
  /**
   * A day-log number this tracker reads its readings from (`weightKg`, `sleepHours`, `steps`,
   * `screenMin`, `waterL`, `deepWorkHours`). Such a tracker has no entries of its own.
   */
  source?: string;
  /** The readings add up (money earned, hours studied): trends and charts show totals per week. */
  sum?: boolean;
  /** Day key a sum tracker's target is counted from (the day it was set). */
  targetFrom?: string;
}

/** One reading of a tracker. Several on one day are allowed (three sets, two payments). */
export interface TrackerEntry extends Base {
  trackerId: string;
  /** Day key, 'YYYY-MM-DD'. */
  date: string;
  value: number;
  note?: string;
}

/* ----------------------------------- cards ---------------------------------- */

export const CARD_GRADES = ['again', 'hard', 'good', 'easy'] as const;
export type CardGrade = (typeof CARD_GRADES)[number];

/** A question and its answer, reviewed on a widening schedule so it stays remembered. */
export interface Card extends Base {
  deck: string;
  front: string;
  back: string;
  /** Day key the card is next due. A new card is due the day it is made. */
  due: string;
  /** Days between the last review and `due`. 0 until the first review. */
  interval: number;
  /** Growth factor of the interval, 1.3 to 3. Starts at 2.5. */
  ease: number;
  /** Reviews answered right in a row. */
  reps: number;
  /** Times the answer was forgotten. */
  lapses: number;
  /** Day key of the last review. */
  lastReviewed?: string;
  /** The grade of the last review. Missing on cards reviewed before it was kept. */
  lastGrade?: CardGrade;
  /** Kept, but never shown for review. */
  suspended?: boolean;
  /** Where the card came from. */
  from?: 'talk' | 'photo' | 'you';
}

/* ---------------------------------- backup ----------------------------------- */
export interface BackupFile {
  app: 'chronicle';
  /** Version of this file envelope. The shape of the rows inside is `schema`. */
  version: 1;
  exportedAt: string;
  /** Data schema that wrote the tables (see data/migrations.ts). Missing in files from before it existed: 1. */
  schema?: number;
  tables: Record<string, unknown[]>;
}
