import { describe, expect, it } from 'vitest';
import { formatSgd, sgdNumber } from './status-money';

describe('formatSgd', () => {
  it('always shows S$ and two decimals', () => {
    expect(formatSgd(12.5, 'en')).toBe('S$12.50');
    expect(formatSgd(48, 'zh')).toBe('S$48.00');
    expect(formatSgd(1234.5, 'en')).toBe('S$1,234.50');
    expect(formatSgd(0, 'ms')).toBe('S$0.00');
  });
  it('whole drops the decimals; a negative keeps its sign in front', () => {
    expect(formatSgd(20, 'en', { whole: true })).toBe('S$20');
    expect(formatSgd(-2, 'en')).toBe('-S$2.00');
  });
  it('sgdNumber is the number part only', () => {
    expect(sgdNumber(48, 'en')).toBe('48.00');
    expect(sgdNumber(1234.5, 'en')).toBe('1,234.50');
  });
});
