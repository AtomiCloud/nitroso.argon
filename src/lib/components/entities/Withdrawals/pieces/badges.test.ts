import { describe, expect, it } from 'vitest';
import { cardLabel, payNowReasonKey, PAYNOW_REASONS } from './badges';

describe('badges', () => {
  it('every contract reason has a key; unknown reasons fall back', () => {
    for (const r of PAYNOW_REASONS) expect(payNowReasonKey(r)).toBe(`withdrawals.pieces.reason.${r}`);
    expect(payNowReasonKey('brand_new')).toBe('withdrawals.pieces.reason.unknown');
  });
  it('cardLabel handles known, unknown and missing brands', () => {
    expect(cardLabel({ brand: 'visa', last4: '4242' })).toBe('Visa •••• 4242');
    expect(cardLabel({ brand: 'mastercard', last4: '5100' })).toBe('Mastercard •••• 5100');
    expect(cardLabel({ brand: 'wacky', last4: '1' })).toBe('Wacky •••• 1');
    expect(cardLabel(null)).toBe('');
  });
});
