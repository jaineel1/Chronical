/** What More lists: everything outside the strips, grouped, one line each. Pure. */

export interface MoreItem {
  label: string;
  /** One line of what it is. */
  what: string;
  to: string;
  /** Router state for a link that opens a sheet on the home (the claude.ai build only). */
  state?: { open: 'areas' | 'quests' };
  /** A short reminder shown under the row (the Drive backup's age). */
  alert?: string;
}

export interface MoreGroup {
  title: string;
  items: MoreItem[];
}

export function moreGroups(hosted: boolean, notes?: { driveBackup?: string }): MoreGroup[] {
  const day: MoreItem[] = [
    { label: 'Morning letter', what: "Last night's letter, quests and stats", to: '/morning' },
    { label: 'Night log', what: "Tonight's log and the letter it asks for", to: '/campfire' },
    { label: 'Weekly review', what: 'The week in one read, and the State of Me', to: '/campfire?view=weekly' },
    { label: 'Monthly digest', what: 'The month compressed for later letters', to: '/campfire?view=monthly' },
    { label: 'Past days', what: 'Open and edit any day you logged', to: '/edit/days' },
  ];
  if (hosted) day.push({ label: 'Promises and quests', what: "What you said you would do, and the letter's quests", to: '/', state: { open: 'quests' } });
  if (hosted) day.push({ label: 'Talk from anywhere', what: 'Send a line with "Hey Siri, Chronicle"', to: '/siri' });
  day.push({ label: 'Apple Health', what: 'Steps, sleep and weight from your iPhone, once a day', to: '/health' });
  if (hosted) day.push({ label: 'Google Calendar', what: 'Send your schedule to your calendar, with phone alerts', to: '/calendar' });
  day.push({ label: 'Money', what: 'What went out and came in, by day and category', to: '/money' });

  const game: MoreItem[] = [
    { label: 'Routines', what: 'What you do, on which days, and what it costs', to: '/edit/routines' },
    { label: 'Goal editor', what: 'Add, edit or park a goal and its stages by hand', to: '/edit/goals' },
    { label: 'Skills', what: 'What you can do, ranked 1 to 100', to: '/edit/skills' },
    { label: 'Books', what: 'Reading now, read, and the wishlist', to: '/edit/books' },
    { label: 'Timetable', what: 'Your week of classes and fixed blocks', to: '/vault/timetable' },
    { label: 'People list', what: 'Everyone in the tree, to add or edit', to: '/edit/people' },
    { label: 'Everything to edit', what: 'All the editors in one place', to: '/edit' },
  ];
  if (hosted) game.splice(5, 0, { label: 'Life areas', what: 'The eleven areas and what is set in each', to: '/', state: { open: 'areas' } });

  const data: MoreItem[] = [
    { label: 'Vault', what: 'Every section of the vault on one page', to: '/vault' },
    { label: 'Backups', what: 'Save a copy, bring one back, exports and storage', to: '/vault/data' },
    { label: 'Sync', what: 'Keep your phone and laptop on one game', to: '/sync' },
    { label: 'Settings', what: 'Name, day rollover, money, models', to: '/vault/settings' },
    { label: 'Letters archive', what: 'Every morning letter and kept affirmation', to: '/vault/letters' },
    { label: 'Prompts archive', what: 'Every prompt sent and the reply it got', to: '/vault/archive' },
    { label: 'State of Me', what: 'The State of Me and your Origin Sheet', to: '/vault/origin' },
    { label: 'Meals', what: 'Saved meals and their calories', to: '/vault/meals' },
    { label: 'Guide', what: 'How the loop works, on every device', to: '/vault/guide' },
    { label: 'Progress photos', what: 'Your photos by day, side by side', to: '/progress' },
  ];
  if (hosted) data.push({ label: 'Speed check', what: 'How fast Claude answers here, at each speed', to: '/speed' });
  if (hosted) data.push({ label: 'Voice check', what: 'Whether the mic and the voice work in this view', to: '/voicecheck' });
  if (hosted) data.splice(data.findIndex((i) => i.to === '/vault/data') + 1, 0, { label: 'Copy to Google Drive', what: 'A copy of your game in your own Drive, on your click', to: '/backup-drive', alert: notes?.driveBackup });

  return [
    { title: 'The day', items: day },
    { title: 'The game', items: game },
    { title: 'Your data', items: data },
  ];
}
