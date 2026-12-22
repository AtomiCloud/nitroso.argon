import { describe, expect, it } from 'vitest';
import { REGRESSED_TOPUP_GAPS, regressedTopupGap } from './known-gaps';
import { monthParam } from './invoices';

describe('regressedTopupGap', () => {
  it('returns the gap for a listed month', () => {
    expect(regressedTopupGap('11-2026')).toEqual({ sgd: 1116, topups: 49, feeRateHighPct: 1.51 });
  });

  it('finds a listed month by the way the page spells it', () => {
    expect(regressedTopupGap(monthParam({ year: 2026, month: 11 }))?.sgd).toBe(1116);
    expect(regressedTopupGap(monthParam({ year: 2025, month: 11 }))?.topups).toBe(1);
  });

  it('returns null for a month whose deposits are complete', () => {
    expect(regressedTopupGap('05-2026')).toBeNull();
    expect(regressedTopupGap('01-2027')).toBeNull();
    expect(regressedTopupGap('')).toBeNull();
  });

  it('does not take an inherited property name for a month', () => {
    expect(regressedTopupGap('constructor')).toBeNull();
    expect(regressedTopupGap('toString')).toBeNull();
  });

  it('carries no percentage where none was measured', () => {
    expect(regressedTopupGap('11-2025')?.feeRateHighPct).toBeNull();
    expect(regressedTopupGap('06-2024')?.feeRateHighPct).toBeNull();
  });
});

describe('REGRESSED_TOPUP_GAPS', () => {
  it('adds up to the 137 top-ups and S$3,223 that zinc documents', () => {
    const gaps = Object.values(REGRESSED_TOPUP_GAPS);
    expect(gaps.reduce((a, g) => a + g.topups, 0)).toBe(137);
    expect(gaps.reduce((a, g) => a + g.sgd, 0)).toBe(3223);
  });

  it('lists only months the picker can spell with two digits', () => {
    for (const key of Object.keys(REGRESSED_TOPUP_GAPS)) expect(key).toMatch(/^\d{2}-\d{4}$/);
  });

  it('never shows a gap without money and a count behind it', () => {
    for (const g of Object.values(REGRESSED_TOPUP_GAPS)) {
      expect(g.sgd).toBeGreaterThan(0);
      expect(g.topups).toBeGreaterThan(0);
    }
  });
});
