import { describe, expect, it } from 'vitest';
import { withoutAmounts } from './horizon';

describe('withoutAmounts', () => {
  it('takes the amount out and leaves the words around it as they were', () => {
    expect(withoutAmounts('Quote ₹5,000 to the cafe')).toBe('Quote [amount] to the cafe');
    expect(withoutAmounts('Invoice of Rs. 12000 due')).toBe('Invoice of [amount] due');
    expect(withoutAmounts('Raise $2.5k from two clients')).toBe('Raise [amount] from two clients');
    expect(withoutAmounts('Pay 1,200 rupees for the gym')).toBe('Pay [amount] for the gym');
    expect(withoutAmounts('₹5 more than last time')).toBe('[amount] more than last time');
    expect(withoutAmounts('Bench 70 kg for 5')).toBe('Bench 70 kg for 5');
  });
});
