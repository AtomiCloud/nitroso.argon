import { describe, expect, it } from 'vitest';
import { canAddExclusion, cashFloatCode, cashFloatErrorKey, coverState, exclusionLabel, partRows } from './cash-float';

const totals = { walletCount: 2, usable: 30.5, withdrawReserve: 1, bookingReserve: 5.25, total: 36.75 };

describe('partRows', () => {
  it('lists usable, being withdrawn, in bookings in that order', () => {
    expect(partRows(totals).map(r => [r.key, r.amount])).toEqual([
      ['usable', 30.5],
      ['withdrawReserve', 1],
      ['bookingReserve', 5.25],
    ]);
  });
});

describe('coverState', () => {
  it('is unavailable without a cover line', () => {
    expect(coverState({ cover: null })).toEqual({ kind: 'unavailable' });
    expect(coverState({})).toEqual({ kind: 'unavailable' });
  });
  it('covers with the margin', () => {
    expect(coverState({ cover: { airwallexAvailable: 40, owed: 31.5, margin: 8.5, covers: true } })).toEqual({
      kind: 'covers',
      margin: 8.5,
      available: 40,
      owed: 31.5,
    });
  });
  it('is short by a positive amount', () => {
    expect(coverState({ cover: { airwallexAvailable: 10, owed: 31.5, margin: -21.5, covers: false } })).toEqual({
      kind: 'short',
      shortBy: 21.5,
      available: 10,
      owed: 31.5,
    });
  });
});

describe('error codes', () => {
  it('reads the code from data or from the problem type', () => {
    expect(cashFloatCode({ data: { code: 'cash_float_already_excluded' } })).toBe('cash_float_already_excluded');
    expect(cashFloatCode({ type: 'https://x/errors/cash_float_not_excluded' })).toBe('cash_float_not_excluded');
    expect(cashFloatCode({ type: 'https://x/errors/role_last_owner' })).toBeUndefined();
    expect(cashFloatCode(null)).toBeUndefined();
  });
  it('maps known codes to keys', () => {
    expect(cashFloatErrorKey('cash_float_user_not_found')).toBe('cashFloat.errors.userNotFound');
    expect(cashFloatErrorKey('nope')).toBeUndefined();
  });
});

describe('form helpers', () => {
  it('needs both an identifier and a note', () => {
    expect(canAddExclusion('a@b.c', 'mine')).toBe(true);
    expect(canAddExclusion('  ', 'mine')).toBe(false);
    expect(canAddExclusion('a@b.c', ' ')).toBe(false);
  });
  it('labels by username, else id', () => {
    expect(exclusionLabel({ username: 'boss', userId: 'u1' })).toBe('@boss');
    expect(exclusionLabel({ username: null, userId: 'u1' })).toBe('u1');
  });
});
