import { describe, expect, it } from 'vitest';
import { sgdNumber } from './status-money';

describe('sgdNumber', () => {
  it('is the number part only (formatSgd itself lives in Wallets/keypad/amount.ts)', () => {
    expect(sgdNumber(48, 'en')).toBe('48.00');
    expect(sgdNumber(1234.5, 'en')).toBe('1,234.50');
  });
});
