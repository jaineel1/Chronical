/**
 * "Hey Claude": hearing the wake phrase in what the microphone wrote down. Speech-to-text spells the
 * name several ways, so the near misses count too. Pure.
 */

const GREETING = '(?:hey|hi|hay|hello|yo)';
const NAME = "(?:claude|claud|claudes|claude's|cloud|clawed|clawd|klaud|klaude|cloude)";
/** "OK" and "okay" are said all day: with them only the name spelled exactly counts. */
const OK = '(?:ok|okay)';
/** The start of a phrase, or right after the end of a sentence inside one. */
const START = `(?:^|(?<=[.!?\u2026]["'\u201d\u2019)\\]]*\\s*))\\s*`;
const WAKE = new RegExp(`${START}(?:${GREETING}[\\s,.!-]*${NAME}|${OK}[\\s,.!-]*claude)(?![\\p{L}'\u2019])[\\s,.!?:;-]*`, 'giu');

/** How long after the wake phrase alone the next words still count as the command. */
export const AWAKE_MS = 8000;
/** Quiet after the last settled phrase before the command is sent. */
export const SILENCE_MS = 1600;

/**
 * The command that follows the last wake phrase in `text`: "" when the phrase ends the text (the
 * command is still to come), null when the phrase is not there.
 */
export function afterWake(text: string): string | null {
  let end = -1;
  for (const m of text.matchAll(WAKE)) end = m.index + m[0].length;
  return end < 0 ? null : text.slice(end).trim();
}

/** A settled phrase joined onto what was already heard, with one space where one is needed. */
export function joinHeard(sofar: string, piece: string): string {
  const next = piece.trim();
  if (!next) return sofar;
  return sofar.trim() ? `${sofar.trimEnd()} ${next}` : next;
}

/** Quiet after the last words before something said in a hands-free conversation is sent. */
export const CHAT_SILENCE_MS = 1100;
/** After the device voice stops, this long of what the microphone hears is still its echo. */
export const ECHO_TAIL_MS = 600;

/** "Claude," or "hey Claude," said in front of a command. */
const ADDRESS = `(?:(?:${GREETING}|ok|okay)[\\s,.!-]*)?${NAME}[\\s,.!-]*`;
const END = '[\\s.,!?]*$';

/** "Stop", "wait", "hold on", "cancel", "never mind": the whole command is one (or two) of these. */
const STOP_WORD = '(?:stop|wait|hold\\s+on|cancel|never\\s?mind)';
const STOP = new RegExp(`^(?:${ADDRESS})?${STOP_WORD}(?:[\\s.,!?]+${STOP_WORD})?(?:[\\s,]+${NAME})?${END}`, 'iu');

/** "Hey Claude, stop": the whole command is a stop word, so nothing is asked and everything stops. */
export function isStopCommand(command: string): boolean {
  return STOP.test(command.trim());
}

/** "Stop listening", "goodbye", "bye Claude", "that's all": said by themselves, they end a hands-free conversation. */
const GOODBYE = new RegExp(
  `^(?:(?:ok|okay|thanks|thank\\s+you)[\\s,.!]+)?(?:${ADDRESS})?(?:stop\\s+listening|good\\s?bye|bye(?:\\s+bye)?|that'?s\\s+all|that\\s+is\\s+all)(?:\\s+for\\s+now)?(?:[\\s,]+(?:${NAME}|thanks|thank\\s+you))*${END}`,
  'iu',
);

export function isGoodbye(said: string): boolean {
  const text = said.trim().replace(/\u2019/g, "'");
  // "bye" alone is too easily a stray word; "bye Claude", "goodbye" and the rest count.
  if (/^bye[\s.,!?]*$/i.test(text)) return false;
  return GOODBYE.test(text);
}

/**
 * What to do with a phrase heard while the device voice speaks (or just after): it is most likely
 * Claude's own voice coming back through the microphone. 'stop' for a stop command by itself, 'wake'
 * for the wake phrase alone (stop speaking, listen), `send` for the wake phrase followed by words,
 * 'drop' for everything else.
 */
export type EchoDecision = { kind: 'drop' } | { kind: 'stop' } | { kind: 'wake' } | { kind: 'send'; text: string };

export function echoDecision(heard: string): EchoDecision {
  if (isStopCommand(heard)) return { kind: 'stop' };
  const command = afterWake(heard);
  if (command === null) return { kind: 'drop' };
  if (!command) return { kind: 'wake' };
  return isStopCommand(command) ? { kind: 'stop' } : { kind: 'send', text: command };
}

/**
 * A line said as a jot: "note: call the bank Friday", "jot, bench 70 6 6 5". Only at the very start of
 * what was said, and only with a pause after the word (a colon, comma, full stop or dash, as dictation
 * writes a pause): "note that I slept badly" is talk, not a jot. The words after it, or undefined.
 */
export function jotFromSpeech(text: string): string | undefined {
  const m = /^\s*(?:note|jot)\s*(?::|,|\.|;|-|–|—)\s*([\s\S]+)$/i.exec(text);
  const rest = m?.[1]?.trim();
  return rest && /[\p{L}\p{N}]/u.test(rest) ? rest : undefined;
}
