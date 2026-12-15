/**
 * The Talk prompt: a conversation with the game master instead of one letter. The first message
 * carries the rules, the task and the same data the nightly prompt reads; every later turn is just
 * what was said. Pure: `gatherNightlyInput` builds the input.
 */
import { OPUS_MODEL, type ModelTier, type SampleEffort, type SampleMessage } from '@/lib/claude/host';
import { WEB_EXCERPT_NODES } from '@/lib/web/excerpt';
import { glanceBlock, notesBlock, targetsBlock, tonightBlock } from './dayLog';
import { RECENT_DAYS, goalsBlock, stateOfMeBlock, webBlock, type NightlyInput } from './nightly';
import { labelStateOfMe } from './retired';
import { GAME_MASTER_PREAMBLE, RULE, VOICE_RULES, joinBlocks, section, stripMoney } from './shared';

/** First line of the note a talk is kept in; the nightly prompt reads the note like any rant. */
export const TALK_NOTE_TITLE = 'Talk with the game master';

/** Without a State of Me the Origin Sheet is the only picture of the player; this much of it comes along. */
const ORIGIN_CHARS = 8000;

export interface TalkTurn {
  who: 'you' | 'gm';
  text: string;
  /** The player cut this answer off before it was finished. */
  cut?: boolean;
  /** Ids of the photos sent with this line (the thumbnails are kept on the device, `photos.ts`). */
  photos?: string[];
  /** A line of the player's kept with Jot: written down without asking Claude, filed the next time they talk. */
  jot?: boolean;
}

function talkTask(input: NightlyInput): string {
  const name = input.displayName.trim() || 'the player';
  return section(
    'This conversation',
    `You are talking with ${name} about their day and their life, live. This is a conversation, not a letter: answer in 2 to 6 short sentences of plain text, no headers, no lists unless they ask for one, and ask at most one question at a time.

Draw the day out of them: what happened, what they did, what they did not do, and why. Listen for the reason under the reason. When the logs show a pattern (a routine that slips on the same weekday, sleep that drops before a bad day, a person who has gone quiet, a goal that has not moved), name it with its dates or numbers and ask what is behind it.

Be honest about the weak points the evidence shows: avoidance, excuses, fears, habits that cost them. Say it plainly and kindly, tied to what they logged or just said. Never flatter, never invent, never guess at what is not there, and say so when the log is too thin to tell.

When they ask what to do or what to change, recommend one or two concrete things: a routine to add, drop or move, a target to adjust, a quest for tomorrow, a person to call. Tie each to one of their goals and to a number.

You are a game master, not a doctor or a therapist. Give no diagnoses. For anything medical, or if they sound in real distress, say plainly that a professional or someone close should hear it too.

Everything said here is kept as a note and read again tonight when the letter is written, so nothing needs repeating in the log.`,
  );
}

/** Everything the game master reads about the player, as markdown. The talk note itself is left out: it travels as the conversation. */
export function buildTalkData(input: NightlyInput): string {
  const recent = input.pastDays.slice(-RECENT_DAYS);
  const origin = input.stateOfMeMd?.trim() ? undefined : input.originSheetMd?.trim().slice(0, ORIGIN_CHARS);
  const notes = input.notes.filter((n) => !n.text.startsWith(TALK_NOTE_TITLE));
  const data = joinBlocks(
    glanceBlock(input.tonight),
    notesBlock(notes),
    targetsBlock(input.targets, input.tonight),
    webBlock(input, WEB_EXCERPT_NODES),
    labelStateOfMe(stateOfMeBlock(input.stateOfMeMd), input.retired?.stateOfMeBeforeFreshStart),
    origin ? section('Origin Sheet', origin) : undefined,
    goalsBlock(input.goals),
    input.skills.length ? section('Skills, 1 to 100', input.skills.map((s) => `${s.name} ${Math.round(s.level * 10) / 10}`).join(' · ')) : undefined,
    section(`Last ${recent.length} ${recent.length === 1 ? 'day' : 'days'}, oldest first`, recent.length ? recent.join('\n') : 'No earlier days logged yet.'),
    tonightBlock(input.tonight),
  );
  return input.excludeMoney ? stripMoney(data) : data;
}

/** The instructions and the data, as the opening of the first message. */
export function buildTalkContext(input: NightlyInput): string {
  return joinBlocks(GAME_MASTER_PREAMBLE, VOICE_RULES, talkTask(input), RULE, buildTalkData(input));
}

/**
 * The messages for one ask: the context rides in front of the player's first line, and the list
 * always ends on the player. Leading game master turns (there are none in practice) are dropped.
 */
export function buildTalkMessages(context: string, turns: readonly TalkTurn[]): SampleMessage[] {
  const from = turns.findIndex((t) => t.who === 'you');
  const kept = from < 0 ? [] : turns.slice(from);
  const out: SampleMessage[] = [];
  for (const t of kept) {
    const role = t.who === 'you' ? 'user' : 'assistant';
    const last = out[out.length - 1];
    // Two turns in a row from one side (a reply that failed) become one message.
    if (last && last.role === role) last.content += `\n\n${t.text}`;
    else out.push({ role, content: t.text });
  }
  while (out.length && out[out.length - 1]!.role !== 'user') out.pop();
  if (!out.length) return [];
  out[0] = { role: 'user', content: `${context.trim()}\n\n${RULE}\n\nThe conversation starts here.\n\n${out[0]!.content}` };
  return out;
}

const LABEL = { you: 'You', gm: 'Game master' } as const;

/**
 * Ends the text of an answer the player cut off, in the note and for the model alike: the letter
 * tonight and the next answer both see that it was not finished.
 */
export const CUT_MARKER = '[cut off by the player]';

const CUT_END = /\s*\[cut off by the player\]\s*$/;

/** The words of a turn as they are written down: a cut answer ends with the marker. */
function turnText(t: TalkTurn): string {
  const text = t.text.trim();
  return t.cut && text && !CUT_END.test(text) ? `${text} ${CUT_MARKER}` : text;
}

/**
 * A line inside a turn that starts with a speaker label ("You:", "Game master:") would read back as a turn of
 * its own. Written down, such a line gets one backslash in front of the label (and a line that already starts
 * with backslashes and a label gets one more), so `unescapeLabels` gives the exact text back. A line that would
 * read as the clear marker is escaped the same way. Old notes have no escapes and read as before.
 */
const LABEL_LINE = /^([ \t]*)(\\*(?:You|Game master):|\\*\[talk cleared\b|\\*\[photo:|\\*\[jotted\])/gm;
const ESCAPED_LABEL_LINE = /^([ \t]*)\\(\\*(?:You|Game master):|\\*\[talk cleared\b|\\*\[photo:|\\*\[jotted\])/gm;

function escapeLabels(text: string): string {
  return text.replace(LABEL_LINE, '$1\\$2');
}

function unescapeLabels(text: string): string {
  return text.replace(ESCAPED_LABEL_LINE, '$1$2');
}

/* ------------------------------------------------------------------ */
/* Photos                                                              */
/* ------------------------------------------------------------------ */

/**
 * A photo sent with a line is written after the line's words as a marker on a line of its own, one per
 * photo: "[photo:k3f9x2ab]". The id names the thumbnail kept on the device; the photo itself is not kept.
 * A line of the player's own that only looks like a marker is escaped like the clear marker.
 */
export function photoMarker(id: string): string {
  return `[photo:${id}]`;
}

/** Ids are short: letters, digits, `-` and `_`. */
export const PHOTO_ID = /^[A-Za-z0-9_-]{1,40}$/;
const PHOTO_LINE = /^[ \t]*\[photo:([A-Za-z0-9_-]{1,40})\][ \t]*$/gm;

/** Takes the marker lines out of a turn's written text: the clean text and the ids, in order. */
function takePhotos(text: string): { text: string; photos: string[] } {
  const photos: string[] = [];
  const clean = text.replace(PHOTO_LINE, (_m, id: string) => {
    photos.push(id);
    return '';
  });
  return { text: clean.replace(/\n{3,}/g, '\n\n').trim(), photos };
}

/** The line sent when photos go with no words. */
export function photoOnlyLine(count: number): string {
  return count === 1 ? 'Here is a photo.' : `Here are ${count} photos.`;
}

/** Ends an earlier line that carried photos, so Claude knows something was shown it can no longer see. */
export function withPhotosNote(count: number): string {
  return count === 1 ? '(with a photo)' : `(with ${count} photos)`;
}

function photoIds(t: TalkTurn): string[] {
  return (t.photos ?? []).filter((id) => PHOTO_ID.test(id));
}

/* ------------------------------------------------------------------ */
/* Jot                                                                 */
/* ------------------------------------------------------------------ */

/**
 * A line kept with Jot ends with this marker on a line of its own: "You: lunch 2 roti dal\n[jotted]". The
 * nightly letter reads it as one of the player's lines with the marker under it. A line of the player's
 * own that only looks like the marker is escaped like the clear marker.
 */
export const JOT_MARKER = '[jotted]';
const JOT_LINE = /^[ \t]*\[jotted\][ \t]*$/gm;

/** Takes the marker line out of a turn's written text. */
function takeJot(text: string): { text: string; jot: boolean } {
  let jot = false;
  const clean = text.replace(JOT_LINE, () => {
    jot = true;
    return '';
  });
  return { text: jot ? clean.replace(/\n{3,}/g, '\n\n').trim() : text, jot };
}

/** How a jotted line reads to Claude: the marker the prompt explains, then the words. */
export const JOT_PREFIX = '[jotted]';

/** The jotted lines not filed yet: those after Claude's last answer, oldest first. */
export function unfiledJots(turns: readonly TalkTurn[]): TalkTurn[] {
  const last = turns.map((t) => t.who).lastIndexOf('gm');
  return turns.slice(last + 1).filter((t) => t.who === 'you' && t.jot === true);
}

/** Jotted lines of an earlier day that were never filed, carried into the first message of a new day. */
export interface CarriedJots {
  date: string;
  /** "Tue 24 Nov", as the player reads it. */
  label: string;
  lines: string[];
}

/** The turn that carries earlier days' unfiled jots, put in front of the first message of the day. */
export function carriedJotsTurn(days: readonly CarriedJots[]): TalkTurn | undefined {
  const with_ = days.filter((d) => d.lines.length);
  if (!with_.length) return undefined;
  const text = with_.map((d) => [`Jotted on ${d.label} (${d.date}) and not filed yet:`, ...d.lines.map((l) => `${JOT_PREFIX} ${l}`)].join('\n')).join('\n\n');
  return { who: 'you', text };
}

/** The talk as the text of its note. A turn with no words and no photos is left out: it could not be read back. */
export function serializeTalk(turns: readonly TalkTurn[]): string {
  return [
    TALK_NOTE_TITLE,
    ...turns
      .map((t) => ({ who: t.who, text: turnText(t), photos: photoIds(t), jot: t.who === 'you' && t.jot === true }))
      .filter((t) => t.text || t.photos.length)
      .map((t) => `${LABEL[t.who]}: ${[escapeLabels(t.text), ...t.photos.map(photoMarker), t.jot ? JOT_MARKER : ''].filter(Boolean).join('\n')}`),
  ].join('\n\n');
}

/**
 * Reads a talk note back. Text that was edited by hand and no longer fits stays with the turn above
 * it; text written above the first turn counts as something the player said, so it is never dropped.
 */
export function parseTalk(text: string): TalkTurn[] {
  return readTurns(afterClear(text));
}

/**
 * Every turn of the day, cleared or not: for readers that want the whole day's words (how many lines
 * were said today, the talks of earlier days). The clear markers themselves are left out.
 */
export function parseTalkAll(text: string): TalkTurn[] {
  return readTurns(text);
}

function readTurns(text: string): TalkTurn[] {
  const body = text.startsWith(TALK_NOTE_TITLE) ? text.slice(TALK_NOTE_TITLE.length) : text;
  const turns: TalkTurn[] = [];
  for (const block of body.split(/\n\n+/)) {
    const piece = block.trim();
    if (!piece || CLEAR_BLOCK.test(piece)) continue;
    const m = /^(You|Game master):\s*([\s\S]*)$/.exec(piece);
    if (m) {
      if (m[2]!.trim()) turns.push({ who: m[1] === 'You' ? 'you' : 'gm', text: m[2]!.trim() });
    } else if (turns.length) {
      turns[turns.length - 1]!.text += `\n\n${piece}`;
    } else {
      turns.push({ who: 'you', text: piece });
    }
  }
  for (const t of turns) {
    // Markers first: an escaped look-alike still has its backslash here, so it stays words.
    const { text, photos } = takePhotos(t.text);
    const jotted = t.who === 'you' ? takeJot(text) : { text, jot: false };
    t.text = unescapeLabels(jotted.text);
    if (photos.length) t.photos = photos;
    if (jotted.jot) t.jot = true;
  }
  for (const t of turns) {
    if (t.who !== 'gm' || !CUT_END.test(t.text)) continue;
    const text = t.text.replace(CUT_END, '').trim();
    if (!text) continue;
    t.text = text;
    t.cut = true;
  }
  return turns;
}

/** The note text after `added` turns are put at the end of what the note holds now. */
export function appendTalk(current: string | undefined, added: readonly TalkTurn[], opts: { beforeJots?: boolean } = {}): string {
  return rewriteTalk(current, (have) => {
    // An answer goes in before lines jotted while it was written: those were not in what it answered.
    let at = have.length;
    if (opts.beforeJots) while (at > 0 && have[at - 1]!.who === 'you' && have[at - 1]!.jot) at--;
    return [...have.slice(0, at), ...added, ...have.slice(at)];
  });
}

/**
 * The player's last line, when Claude has not answered it and it is not a jot yet, made a jot: a line a
 * call could not answer (a usage limit) is kept to be filed next time. The note is unchanged otherwise.
 */
export function jotLastLine(current: string | undefined): string | undefined {
  if (!current) return current;
  let changed = false;
  const next = rewriteTalk(current, (have) => {
    const last = have.length - 1;
    const t = have[last];
    if (!t || t.who !== 'you' || t.jot || t.photos?.length) return have;
    changed = true;
    return [...have.slice(0, last), { ...t, jot: true }];
  });
  return changed ? next : current;
}

/** The note with the turns after its last clear rewritten by `fn`; what was said before the clear stays as written. */
function rewriteTalk(current: string | undefined, fn: (turns: TalkTurn[]) => TalkTurn[]): string {
  const turns = fn(current ? parseTalk(current) : []);
  const head = current ? clearedHead(current) : '';
  if (!head) return serializeTalk(turns);
  // What was said before the last clear stays exactly as it is written; only the talk after it is rewritten.
  const body = serializeTalk(turns).slice(TALK_NOTE_TITLE.length).trim();
  return body ? `${head}\n\n${body}` : head;
}

/**
 * Takes out of the talk the jotted lines that `ours` claims (lines that were never words for Claude: a
 * line a newer build files by itself, kept as a jot by an older one). Returns the note text without
 * them and the lines taken; the same text when there are none.
 */
export function takeJots(current: string | undefined, ours: (text: string) => boolean): { text: string | undefined; taken: string[] } {
  if (!current) return { text: current, taken: [] };
  const taken: string[] = [];
  const next = rewriteTalk(current, (have) =>
    have.filter((t) => {
      if (t.who !== 'you' || !t.jot || t.photos?.length || !ours(t.text)) return true;
      taken.push(t.text);
      return false;
    }),
  );
  return taken.length ? { text: next, taken } : { text: current, taken };
}

/* ------------------------------------------------------------------ */
/* Clear chat                                                          */
/* ------------------------------------------------------------------ */

/**
 * "Clear chat" writes this line into the day's talk note, as a paragraph of its own: the conversation
 * on screen and the turns sent to Claude start after the last one, while the words above it stay in
 * the note (tonight's letter reads the whole note, marker and all). "[talk cleared 00:12]".
 */
export function clearMarker(at: Date): string {
  return `[talk cleared ${String(at.getHours()).padStart(2, '0')}:${String(at.getMinutes()).padStart(2, '0')}]`;
}

/** A paragraph that is a clear marker (a turn's own text that looks like one is escaped when written). */
const CLEAR_BLOCK = /^\[talk cleared(?: \d{1,2}:\d{2})?\]$/;
/** The same, found in a note's text: at the start or after a blank line, and ending a paragraph. */
const CLEAR_IN_TEXT = /(?:^|\n\n)[ \t]*\[talk cleared(?: \d{1,2}:\d{2})?\][ \t]*(?=\n\n|\s*$)/g;

/** Where the note's last clear marker ends; -1 when it was never cleared. */
function lastClearEnd(text: string): number {
  let end = -1;
  for (const m of text.matchAll(CLEAR_IN_TEXT)) end = m.index + m[0].length;
  return end;
}

/** The note's text up to and including its last clear marker; '' when it was never cleared. */
function clearedHead(text: string): string {
  const end = lastClearEnd(text);
  return end < 0 ? '' : text.slice(0, end).trim();
}

/** The note's text after its last clear marker (all of it when it was never cleared). */
function afterClear(text: string): string {
  const end = lastClearEnd(text);
  return end < 0 ? text : text.slice(end);
}

/** The talk note after "Clear chat": the marker at the end. A talk that is already empty is left as it is. */
export function clearTalkText(current: string | undefined, at: Date): string {
  const text = (current ?? '').trim();
  if (!text || !parseTalk(text).length) return text;
  return `${text}\n\n${clearMarker(at)}`;
}

/**
 * The talk as the sampler needs it: turns without words dropped, two neighbours from the same
 * speaker joined into one (a blank line between), and a cut answer ending with the marker so the
 * model knows it was interrupted. A line that carried photos ends with "(with a photo)": only the call
 * that sent them saw them. `current` is the index of the line being sent now, whose photos travel with
 * the call itself, so it gets no note. The result alternates; it may still start or end on either side.
 */
export function alternating(turns: readonly TalkTurn[], opts: { current?: number } = {}): TalkTurn[] {
  const out: TalkTurn[] = [];
  for (const [i, t] of turns.entries()) {
    const shown = i === opts.current ? 0 : photoIds(t).length;
    const said = turnText(t);
    const words = t.who === 'you' && t.jot && said ? `${JOT_PREFIX} ${said}` : said;
    const text = shown ? [words, withPhotosNote(shown)].filter(Boolean).join(' ') : words;
    if (!text) continue;
    const last = out[out.length - 1];
    if (last && last.who === t.who) last.text += `\n\n${text}`;
    else out.push({ who: t.who, text });
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* How hard to think about one line                                    */
/* ------------------------------------------------------------------ */

/** 'auto' picks per line with `effortFor`; the others are used as they are. */
export type EffortMode = 'auto' | SampleEffort;

/** Longer than this, a line is worth thinking about whatever it says. */
export const LONG_LINE_CHARS = 240;

/** Plain reports of the day: sleep, food, weight, things done, numbers. */
const FACT =
  /\d|\b(?:slept|sleep|woke|ate|eaten|drank|drink|weighed|weigh|weight|did|done|finished|completed|skipped|ran|run|walked|walk|steps|gym|workout|trained|lifted|studied|read|meditated|kg|kcal|calories|protein|carbs|fat|water|litres?|liters?|hours?|hrs?|mins?|minutes|breakfast|lunch|dinner|snack|coffee|tea)\b/i;

/** By voice, what is still worth a medium think: plans, goals, routines and decisions. */
const VOICE_MEDIUM =
  /\b(?:plans?|planning|planned|goals?|routines?|timetable|schedule[ds]?|decide|deciding|decision|choose|choice|should|whether|what if|is it worth|career|quit)\b/i;

/** Feelings and trouble: never answered in a hurry, even in a short line. */
const FELT = /\b(?:feel\w*|felt|sad|angry|upset|anxious|anxiety|stress\w*|scared|afraid|lonely|alone|fight|fought|argu\w*|cried|hurt|hate|worried|worry|lost|failed|panic\w*)\b/i;

/* ------------------------------------------------------------------ */
/* Pace: which model answers one line, and how long it thinks          */
/* ------------------------------------------------------------------ */

/**
 * How one line is answered. `quick`: the fastest tier, no thinking (writing something down, a simple
 * lookup). `steady`: the default tier, a little thinking (judgment, feelings, a photo, filing several
 * jots). `deep`: Opus with real thinking (planning a day or week, setting up goals or routines, a review).
 */
export type Pace = 'quick' | 'steady' | 'deep';

/** The stored setting keeps its old keys: 'low' is Fast, 'medium' Balanced, 'high' Deep. */
export const PACE_OF_MODE: Record<SampleEffort, Pace> = { low: 'quick', medium: 'steady', high: 'deep' };
const EFFORT_OF_PACE: Record<Pace, SampleEffort> = { quick: 'low', steady: 'medium', deep: 'high' };

export interface PaceContext {
  /** Said in a hands-free or "Hey Claude" conversation: never deep. */
  byVoice?: boolean;
  /** Photos sent with the line. */
  photos?: number;
  /** Jotted lines travelling with this one, to be filed. */
  jots?: number;
  /** The place he is talking from asks for care: never quick in auto. */
  space?: 'steady';
  /** The first setup talk (no routine, no goal): auto goes deep. */
  setup?: boolean;
}

/** Planning a day or week, setting up goals or routines, a review, "think": worth the largest model. */
const DEEP_PACE =
  /\b(?:plan (?:my|the|out|for)\b|plan (?:today|tomorrow|this|next)\b|re-?plan\w*|planning|set (?:me )?up|setup|new (?:goal|routine|program)|add (?:a |another )?(?:goal|routine|program)|(?:my |a )?goals? for\b|change (?:my )?(?:timetable|routine|goals?)|review|think\w*|strategy|roadmap|restructure)\b/i;

/** Questions and decisions that need judgment, and the parts of life where a wrong word costs. */
const JUDGE =
  /\b(?:why|how|should|shall i|what if|what about|would it|is it worth|business|clients?|agency|revenue|income|salary|money|budget|cost|costs|price|pricing|invest\w*|loan|debt|savings?|decide|deciding|decision|choose|choice|whether|quit|career|advice|recommend\w*|suggest\w*)\b|\bwhat (?:do|did|does|would|should|can|could)\b|[₹$€£]|\brs\.?\s*\d/i;

/** Simple lookups: what is next, when is, how many. Answered from what the prompt holds. */
const LOOKUP =
  /^(?:what(?:'s|s| is| are)? (?:next|on|left|due|planned|my plan|the plan|coming up)\b|when(?:'s| is| are)\b|how many\b|how much (?:protein|water|kcal|calories|sleep|did)\b|did i\b|have i\b|show(?: me)?\b|open\b|where(?:'s| is| are)\b)/i;

/** A line this short that only reports facts, a date or a jot is written down quickly. */
const SHORT_LINE_CHARS = 140;
/** A lookup is a short question. */
const LOOKUP_CHARS = 80;

/** A date or a thing to remember: "exam on the 12th", "call the bank friday", "remind me". */
const DATED = /\b(?:today|tomorrow|tonight|monday|tuesday|wednesday|thursday|friday|saturday|sunday|next week|remind|note|remember|jot|deadline|exam|due)\b/i;

/**
 * The pace for one line. A fixed mode is used as it is (Fast, Balanced, Deep). In 'auto': writing
 * something down (a number, food, done or not done, a fact, a date, a jot) and simple lookups are
 * `quick`; judgment, feelings, a photo, a long line and filing several jots are `steady`; planning,
 * setting up, a review and "think" are `deep`. Hands-free: `quick`, or `steady` for plans, decisions
 * and feelings, never `deep`. A place that asks for care (`space`) is never `quick`.
 */
export function paceFor(line: string, mode: EffortMode, ctx: PaceContext = {}): Pace {
  if (mode !== 'auto') return PACE_OF_MODE[mode];
  const pace = autoPace(line.trim().replace(/\s+/g, ' '), ctx);
  return ctx.space === 'steady' && pace === 'quick' ? 'steady' : pace;
}

function autoPace(text: string, ctx: PaceContext): Pace {
  const careful = (ctx.photos ?? 0) > 0 || (ctx.jots ?? 0) > 1 || FELT.test(text);
  if (ctx.byVoice) return careful || VOICE_MEDIUM.test(text) ? 'steady' : 'quick';
  if (ctx.setup || DEEP_PACE.test(text)) return 'deep';
  // A long line is usually a lot said at once, not a request to plan: full history, light thinking.
  if (careful || text.length > LONG_LINE_CHARS) return 'steady';
  if (text.length <= LOOKUP_CHARS && LOOKUP.test(text)) return 'quick';
  if (JUDGE.test(text) || text.includes('?')) return 'steady';
  if (text.length <= SHORT_LINE_CHARS && (FACT.test(text) || DATED.test(text))) return 'quick';
  return 'steady';
}

/**
 * What a pace asks the host for. `deep` thinks 'high' only in the first setup talk.
 *
 * `quick` and `steady` ask for the same model. Measured on the owner's page with /speed (29 Nov 2026,
 * three lines each): the host's quick tier wrote its first word after 3.0 to 8.0 s, the default tier at
 * low effort after 0.8 to 5.6 s, and the totals were level. So the fast pace is the default tier with
 * the shorter history and the one-round finish, not the quick tier. Run /speed again before changing this.
 */
export function paceOptions(pace: Pace, opts: { setup?: boolean } = {}): { model?: string; modelTier: ModelTier; effort?: SampleEffort } {
  if (pace === 'quick' || pace === 'steady') return { modelTier: 'default', effort: 'low' };
  return { model: OPUS_MODEL, modelTier: 'complex', effort: opts.setup ? 'high' : 'medium' };
}

/**
 * Kept for old callers: the pace of a line as the old effort scale (quick 'low', steady 'medium',
 * deep 'high'). The first line of the day no longer counts by itself; `firstOfDay` is ignored.
 */
export function effortFor(line: string, mode: EffortMode, _firstOfDay: boolean, opts: { byVoice?: boolean } = {}): SampleEffort {
  return EFFORT_OF_PACE[paceFor(line, mode, opts)];
}
