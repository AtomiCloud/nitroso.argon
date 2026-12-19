import { describe, it, expect } from 'vitest';
import { resolveMinimum, MIN_WITHDRAWAL_AMOUNT } from './minimum';
import { checkSourceAmount } from './pieces/sources';
import { makeCreateWithdrawalSchema } from './withdrawal';

describe('minimum withdrawal from the API (zinc #115)', () => {
  it('uses the server value when sane, else falls back to 1.00', () => {
    expect(resolveMinimum(5)).toBe(5);
    expect(resolveMinimum(0.5)).toBe(0.5);
    for (const bad of [undefined, null, 0, -1, Number.NaN, Number.POSITIVE_INFINITY])
      expect(resolveMinimum(bad as number | null | undefined)).toBe(MIN_WITHDRAWAL_AMOUNT);
  });

  it('a source amount below the server minimum is refused, whole balance still allowed', () => {
    const row = { availableCents: 2000 };
    expect(checkSourceAmount('3', row, 5).error).toBe('belowMinimum');
    expect(checkSourceAmount('5', row, 5).error).toBeNull();
    expect(checkSourceAmount('3', { availableCents: 300 }, 5).error).toBeNull();
    // default stays 1.00
    expect(checkSourceAmount('0.5', row).error).toBe('belowMinimum');
    expect(checkSourceAmount('1', row).error).toBeNull();
  });

  it('the legacy form schema follows the server minimum and names it in the message', () => {
    const schema = makeCreateWithdrawalSchema('en', { usable: 50, method: 'PayNow', pool: null, minimum: 5 } as never);
    const bad = schema.safeParse({ amount: 3, payNowNumber: '91234567', payeeName: 'Test User' });
    expect(bad.success).toBe(false);
    const messages = bad.success
      ? []
      : (bad as { error: { issues: { message: string }[] } }).error.issues.map(i => i.message);
    expect(messages).toContain('The minimum is S$5.00, or withdraw your whole remaining balance');
  });
});
