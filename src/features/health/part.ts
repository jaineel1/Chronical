/** What Claude sees of Apple Health: a context line and look kind `health`. No tool fields. See console/partTypes.ts. */
import type { AssistantPart } from '@/features/console/partTypes';
import { addDays } from '@/lib/dates';
import { applyHealthLine, healthDayText, healthDays } from './apply';

/** The longest context block. */
export const HEALTH_CONTEXT_CHARS = 300;
/** Days the look reads. */
export const HEALTH_LOOK_DAYS = 14;

async function context(at: { date: string }): Promise<string | undefined> {
  const yesterday = addDays(at.date, -1);
  const days = await healthDays(yesterday, at.date);
  const parts: string[] = [];
  for (const [date, label] of [[at.date, 'Today'], [yesterday, 'Yesterday']] as const) {
    const d = days.find((x) => x.date === date);
    const text = d ? healthDayText(d) : '';
    if (text) parts.push(`${label}: ${text}.`);
  }
  if (!parts.length) return undefined;
  const block = `## Apple Health\n${parts.join(' ')}`;
  return block.length <= HEALTH_CONTEXT_CHARS ? block : `${block.slice(0, HEALTH_CONTEXT_CHARS - 1).trimEnd()}…`;
}

async function lookHealth(_input: unknown, at: { date: string }): Promise<string> {
  const from = addDays(at.date, -(HEALTH_LOOK_DAYS - 1));
  const days = await healthDays(from, at.date);
  const lines = days.map((d) => healthDayText(d, true)).map((t, i) => `- ${days[i]!.date}: ${t}`);
  if (!lines.length) return `No Apple Health numbers in the last ${HEALTH_LOOK_DAYS} days. He sets up the shortcut on the Apple Health screen.`;
  return [`Apple Health, last ${HEALTH_LOOK_DAYS} days, newest first. Numbers marked his own were typed or said, not from Health.`, ...lines].join('\n');
}

const RULES = `- The Apple Health numbers come from his iPhone once a day. Use steps and sleep when planning the day (a short night means a lighter morning, a low-step day means a walk fits). Say the number, not a verdict.
- Nothing from Health is a diagnosis. Never judge a heart rate, a weight or a sleep figure as good or bad health; if he asks what a number means medically, say a doctor is the one to ask.
- A line that starts with "health " and holds key=value pairs is filed by the app itself; do not log those numbers again.`;

export const healthPart: AssistantPart = {
  id: 'health',
  shelf: { label: 'Apple Health', path: '/health' },
  looks: { health: lookHealth },
  screens: { health: { path: '/health', label: 'Apple Health' } },
  toolNotes: 'look health: the last 14 days of Apple Health numbers, one line per day, each number marked when it is his own rather than from Health.',
  rules: { title: 'Apple Health', body: RULES },
  context,
  examples: {
    setup: async () => {
      await applyHealthLine('health steps=8000 sleep=7 resting=58');
    },
    looks: [{ what: 'health' }],
  },
};
