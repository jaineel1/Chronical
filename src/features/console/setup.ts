/** Read-only: is there anything to play with yet? Read live by the voice session. */
import { db } from '@/data/db';

/** True when there is no unarchived routine and no active goal: the home screen invites the setup talk. */
export async function readNeedsSetup(): Promise<boolean> {
  const routine = await db.routines.filter((r) => !r.archived).first();
  if (routine) return false;
  const goal = await db.goals.where('status').equals('active').first();
  return !goal;
}
