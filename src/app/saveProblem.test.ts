import { describe, expect, it } from 'vitest';
import { OTHER_PLAYER_MESSAGE } from '@/data/hostSave';
import { saveProblem } from './Shell';

describe('saveProblem', () => {
  it('keeps the first sentence without its bracketed detail', () => {
    const two =
      'This browser and your Claude save hold two different games (one started 2026-08-01, one started 2026-09-28). Nothing was changed. In Vault, Data, use the save in your Claude account.';
    expect(saveProblem(two)).toBe('this browser and your Claude save hold two different games.');
    expect(saveProblem(OTHER_PLAYER_MESSAGE)).toBe("this browser holds another player's game.");
    expect(saveProblem('The store is not answering')).toBe('the store is not answering');
  });
});
