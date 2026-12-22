import { describe, expect, it } from 'vitest';
import { approveTotals, legSourceLines, readablePhone } from './where-money';

describe('where-money helpers', () => {
  it('lists the top-ups behind a leg oldest first, with the whole top-up when it is known', () => {
    const leg = {
      slices: [
        { lotId: 'l2', amount: 5, source: 'Card', pieceCreatedAt: '2026-12-20T14:10:00Z' },
        { lotId: 'l1', amount: 20, source: 'Card', pieceCreatedAt: '2026-12-03T09:30:00Z' },
      ],
    };
    const lines = legSourceLines(leg as never, { l1: 50 });
    // the slice's own total wins, and a missing one is never invented
    expect(
      legSourceLines({
        slices: [{ lotId: 'z', amount: 1, source: 'Card', pieceCreatedAt: '2026-12-01T00:00:00Z', topUpAmount: 30 }],
      } as never)[0].topUp,
    ).toBe(30);
    expect(lines.map(l => [l.lotId, l.amount, l.topUp])).toEqual([
      ['l1', 20, 50],
      ['l2', 5, null],
    ]);
  });

  it('sums the legs in cents', () => {
    const t = approveTotals([
      { gross: 20, fee: 0.8, net: 19.2 },
      { gross: 10, fee: 0.4, net: 9.6 },
      { gross: 5, fee: 0.2, net: 4.8 },
      { gross: 25, fee: 1, net: 24 },
    ]);
    expect(t).toEqual({ gross: 60, fee: 2.4, net: 57.6 });
  });

  it('shows a Singapore mobile number the way a person reads it', () => {
    expect(readablePhone('+65-91234567')).toBe('+65 9123 4567');
    expect(readablePhone('+6591234567')).toBe('+65 9123 4567');
    expect(readablePhone('81234567')).toBe('+65 8123 4567');
    expect(readablePhone('+65-XXXX4567')).toBe('+65-XXXX4567');
    expect(readablePhone(null)).toBe('');
  });
});
