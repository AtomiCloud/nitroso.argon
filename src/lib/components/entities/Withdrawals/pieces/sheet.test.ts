import { describe, expect, it } from 'vitest';
import type { WithdrawalSourcesRes } from '$lib/api/core/data-contracts';
import { quoteCard, sameSgDay, sourceBoxes, withdrawChips, WITHDRAW_CHIPS } from './sheet';
import { sourceRows } from './sources';

const listing = (extra: Record<string, unknown> = {}): Pick<WithdrawalSourcesRes, 'sources'> => ({
  sources: [
    {
      key: 'card:visa-0008',
      kind: 'card',
      card: { brand: 'visa', last4: '0008' },
      available: 30,
      verified: true,
      ...extra,
    },
    { key: 'paynow', kind: 'paynow', available: 26, verified: true, reasons: ['paynow_deposit'] },
  ],
});

describe('sourceBoxes', () => {
  it('splits the card into brand + last4 and keeps every row field', () => {
    const l = listing();
    const [visa, paynow] = sourceBoxes(sourceRows(l), l);
    expect(visa).toMatchObject({
      key: 'card:visa-0008',
      kind: 'card',
      brand: 'Visa',
      last4: '0008',
      availableCents: 3000,
    });
    expect(paynow).toMatchObject({ key: 'paynow', kind: 'paynow', brand: '', last4: '' });
  });

  it('has no top-up dates until zinc sends them (older zinc: the label just omits the date)', () => {
    const l = listing();
    const [visa] = sourceBoxes(sourceRows(l), l);
    expect(visa.firstTopUpAt).toBeNull();
    expect(visa.lastTopUpAt).toBeNull();
  });

  it('reads firstTopUpAt / lastTopUpAt when present; one alone fills both; junk is ignored', () => {
    let l = listing({ firstTopUpAt: '2026-12-12T02:00:00Z', lastTopUpAt: '2026-12-19T02:00:00Z' });
    expect(sourceBoxes(sourceRows(l), l)[0]).toMatchObject({
      firstTopUpAt: '2026-12-12T02:00:00Z',
      lastTopUpAt: '2026-12-19T02:00:00Z',
    });
    l = listing({ lastTopUpAt: '2026-12-19T02:00:00Z' });
    expect(sourceBoxes(sourceRows(l), l)[0]).toMatchObject({
      firstTopUpAt: '2026-12-19T02:00:00Z',
      lastTopUpAt: '2026-12-19T02:00:00Z',
    });
    l = listing({ firstTopUpAt: 'not a date', lastTopUpAt: 42 });
    expect(sourceBoxes(sourceRows(l), l)[0]).toMatchObject({ firstTopUpAt: null, lastTopUpAt: null });
  });
});

describe('withdrawChips', () => {
  it('S$10/20/50 then Max = the whole source', () => {
    expect(WITHDRAW_CHIPS).toEqual([10, 20, 50]);
    expect(withdrawChips(3000)).toEqual([
      { dollars: 10, cents: 1000, enabled: true },
      { dollars: 20, cents: 2000, enabled: true },
      { dollars: 50, cents: 5000, enabled: false },
      { dollars: 'max', cents: 3000, enabled: true },
    ]);
  });
  it('a chip equal to the source is allowed; an empty source has no usable chip', () => {
    expect(withdrawChips(2000)[1].enabled).toBe(true);
    expect(withdrawChips(0).every(c => !c.enabled)).toBe(true);
  });
});

describe('sameSgDay', () => {
  it('compares calendar days in Singapore time', () => {
    expect(sameSgDay('2026-12-19T01:00:00Z', '2026-12-19T15:59:00Z')).toBe(true);
    expect(sameSgDay('2026-12-18T15:59:00Z', '2026-12-18T16:00:00Z')).toBe(false);
  });
});

describe('quoteCard', () => {
  it('takes brand + last4 from the quote source', () => {
    expect(quoteCard({ source: { key: 'x', kind: 'card', card: { brand: 'mastercard', last4: '5100' } } })).toEqual({
      brand: 'Mastercard',
      last4: '5100',
    });
    expect(quoteCard({ source: { key: 'paynow', kind: 'paynow' } })).toEqual({ brand: '', last4: '' });
    expect(quoteCard(null)).toEqual({ brand: '', last4: '' });
  });
});
