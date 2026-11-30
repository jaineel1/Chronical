/** The calendar as Claude sees it: whether the schedule goes to his Google Calendar, and what that means for alerts. */
import { profileRepo } from '@/data/repo';
import type { AssistantPart } from '@/features/console/partTypes';
import { isHosted } from '@/lib/claude/host';
import { clockTime } from '@/lib/game/calendar';
import { alertOf, whatOf } from './mirror';
import { getMirrorStatus } from './status';

export const CALENDAR_RULES =
  'With the calendar on, anything given a time today or tomorrow (plan blocks, timed dates, routine windows) reaches his Google Calendar within a minute and his phone alerts him before it: say so instead of promising an alarm. You cannot set a Clock-app alarm. With it off, mention once that he can turn it on at More, Google Calendar.';

const WHAT_NAMES: [keyof ReturnType<typeof whatOf>, string][] = [
  ['plan', 'plan blocks'],
  ['dated', 'dates'],
  ['routines', 'routine windows'],
  ['classes', 'classes'],
];

/** The context block: one or two lines. `undefined` outside the claude.ai build, where it cannot run. */
export async function calendarContext(now: Date = new Date()): Promise<string | undefined> {
  if (!isHosted()) return undefined;
  const cal = (await profileRepo.get())?.settings.calendar;
  if (!cal?.on) return '## Calendar\nOff: nothing goes to his Google Calendar. He can turn it on at More, Google Calendar.';
  const what = whatOf(cal);
  const sends = WHAT_NAMES.filter(([k]) => what[k]).map(([, n]) => n);
  const where = cal.calendarName ? `"${cal.calendarName.slice(0, 60)}"` : 'his main calendar';
  const status = getMirrorStatus();
  const last = status.lastAt ? ` Last sent ${sentWhen(status.lastAt, now)}.` : '';
  const problem = status.error ? ` The last send failed (${status.error}).` : '';
  return `## Calendar\nOn: ${sends.length ? sends.join(', ') : 'nothing'} go to ${where} as events, alerts ${alertOf(cal)} minutes before.${last}${problem}`;
}

function sentWhen(at: number, now: Date): string {
  const d = new Date(at);
  const sameDay = d.toDateString() === now.toDateString();
  return sameDay ? `at ${clockTime(d)}` : `on ${d.toDateString().slice(0, 10)} at ${clockTime(d)}`;
}

export const calendarPart: AssistantPart = {
  id: 'calendar',
  shelf: { label: 'Calendar', path: '/calendar' },
  screens: { calendar: { path: '/calendar', label: 'Google Calendar' } },
  rules: { title: 'Calendar', body: CALENDAR_RULES },
  context: async (at) => calendarContext(at.now),
};
