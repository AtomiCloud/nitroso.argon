import { describe, expect, it } from 'vitest';
import { PIECES, LOT } from '$lib/api/pieces-mock/fixtures';
import {
  allSelected,
  buildPicks,
  clearAll,
  initialSelection,
  isWithdrawable,
  picksKey,
  selectAll,
  withdrawableCents,
} from './selection';

const pieces = [PIECES.card, PIECES.payNow, PIECES.promo];

describe('selection', () => {
  it('defaults to nothing ticked, each amount holding the full withdrawable amount at 2dp', () => {
    const sel = initialSelection(pieces);
    expect(sel[LOT.card]).toEqual({ checked: false, amountText: '30.00' });
    expect(sel[LOT.payNow]).toEqual({ checked: false, amountText: '26.00' });
    expect(sel[LOT.promo].amountText).toBe('0.00');
    expect(buildPicks(pieces, sel).picks).toEqual([]);
  });

  it('promo (blocked) pieces are never withdrawable, even when ticked', () => {
    expect(isWithdrawable(PIECES.promo)).toBe(false);
    expect(withdrawableCents(PIECES.promo)).toBe(0);
    const sel = { ...initialSelection(pieces), [LOT.promo]: { checked: true, amountText: '5.00' } };
    expect(buildPicks(pieces, sel).picks).toEqual([]);
  });

  it('select all ticks every withdrawable piece but not promo', () => {
    const sel = selectAll(pieces, initialSelection(pieces));
    expect(sel[LOT.card].checked).toBe(true);
    expect(sel[LOT.payNow].checked).toBe(true);
    expect(sel[LOT.promo].checked).toBe(false);
    expect(allSelected(pieces, sel)).toBe(true);
    expect(buildPicks(pieces, sel).picks).toEqual([
      { lotId: LOT.card, amount: 30 },
      { lotId: LOT.payNow, amount: 26 },
    ]);
    expect(allSelected(pieces, clearAll(sel))).toBe(false);
  });

  it('select all keeps a valid typed amount and resets an invalid one', () => {
    const base = initialSelection(pieces);
    const sel = selectAll(pieces, {
      ...base,
      [LOT.card]: { checked: false, amountText: '12.50' },
      [LOT.payNow]: { checked: false, amountText: 'oops' },
    });
    expect(sel[LOT.card].amountText).toBe('12.50');
    expect(sel[LOT.payNow].amountText).toBe('26.00');
  });

  it('reports per-piece errors and leaves bad rows out of the picks', () => {
    const base = selectAll(pieces, initialSelection(pieces));
    const built = buildPicks(pieces, {
      ...base,
      [LOT.card]: { checked: true, amountText: '30.01' },
      [LOT.payNow]: { checked: true, amountText: '1.234' },
    });
    expect(built.errors).toEqual({ [LOT.card]: 'exceedsAvailable', [LOT.payNow]: 'tooManyDecimals' });
    expect(built.picks).toEqual([]);
    expect(buildPicks(pieces, { ...base, [LOT.card]: { checked: true, amountText: '' } }).errors[LOT.card]).toBe(
      'required',
    );
    expect(buildPicks(pieces, { ...base, [LOT.card]: { checked: true, amountText: '0' } }).errors[LOT.card]).toBe(
      'notPositive',
    );
  });

  it('a partial pick is sent as typed (2dp), in piece order', () => {
    const sel = { ...selectAll(pieces, initialSelection(pieces)), [LOT.card]: { checked: true, amountText: '20' } };
    const built = buildPicks(pieces, sel);
    expect(built.picks[0]).toEqual({ lotId: LOT.card, amount: 20 });
    expect(built.key).toBe(picksKey(built.picks));
  });

  it('a piece with a blocked part can only be picked up to its withdrawable part', () => {
    const partlyBlocked = {
      ...PIECES.card,
      available: 30,
      cardAmount: 25,
      blockedAmount: 5,
      blockedReason: 'paynow_disabled' as const,
    };
    expect(withdrawableCents(partlyBlocked)).toBe(2500);
    const sel = { [partlyBlocked.id]: { checked: true, amountText: '25.01' } };
    expect(buildPicks([partlyBlocked], sel).errors[partlyBlocked.id]).toBe('exceedsAvailable');
    expect(buildPicks([partlyBlocked], { [partlyBlocked.id]: { checked: true, amountText: '25' } }).picks).toHaveLength(
      1,
    );
  });

  it('the picks key identifies exactly one set of picks', () => {
    expect(picksKey([{ lotId: 'a', amount: 1.5 }])).not.toBe(picksKey([{ lotId: 'a', amount: 1.51 }]));
    expect(picksKey([])).toBe('');
  });
});
