import { describe, it, expect } from 'vitest';
import type { WalletPrincipalRes } from '$lib/api/core/data-contracts';
import { cardCheck, cardLines, hasCardMoney, parseOwner, parsePool } from './paynow-card-check';

const wallet = (usable: number, withdrawReserve: number): WalletPrincipalRes =>
  ({ id: 'w', usable, withdrawReserve, bookingReserve: 0 }) as WalletPrincipalRes;
const pool = (p: number, windowDays = 90) => ({ pool: p, windowDays });

describe('cardCheck: how much of a PayNow payout could have gone back to a card', () => {
  it('no card money: nothing to warn about', () => {
    const c = cardCheck(50, wallet(0, 50), pool(0))!;
    expect(c.cardShare).toBe(0);
    expect(hasCardMoney(c)).toBe(false);
  });
  it('all the wallet is card money: the whole payout could go to a card', () => {
    const c = cardCheck(50, wallet(0, 50), pool(50))!;
    expect(c.cardShare).toBe(50);
    expect(c.nonCard).toBe(0);
  });
  it('mixed wallet: only the part above the non-card money warns', () => {
    // wallet 100 = 30 card + 70 other; a 80 payout can hide 10 of card money
    const c = cardCheck(80, wallet(20, 80), pool(30))!;
    expect(c.nonCard).toBe(70);
    expect(c.cardShare).toBe(10);
  });
  it('payout that fits inside the non-card money does not warn (pool > 0 alone is not enough)', () => {
    const c = cardCheck(70, wallet(30, 70), pool(30))!;
    expect(c.cardShare).toBe(0);
    expect(hasCardMoney(c)).toBe(false);
  });
  it('a pool bigger than the wallet (spent on bookings) means any payout could go to a card, never more than the payout', () => {
    const c = cardCheck(20, wallet(0, 20), pool(500))!;
    expect(c.nonCard).toBe(0);
    expect(c.cardShare).toBe(20);
  });
  it('works in cents (no float dust)', () => {
    const c = cardCheck(0.3, wallet(0, 0.3), pool(0.1 + 0.2))!;
    expect(c.cardShare).toBe(0.3);
    expect(cardCheck(0.3, wallet(0, 0.3), pool(0))!.cardShare).toBe(0);
  });
  it('refuses anything that is not a finite non-negative amount', () => {
    expect(cardCheck(NaN, wallet(0, 1), pool(1))).toBeNull();
    expect(cardCheck(5, wallet(-1, 1), pool(1))).toBeNull();
  });
});

describe('parsers', () => {
  it('parsePool needs a finite non-negative pool; a missing window becomes 0', () => {
    expect(parsePool({ pool: 12.5, windowDays: 90 })).toEqual({ pool: 12.5, windowDays: 90 });
    expect(parsePool({ pool: 1 })).toEqual({ pool: 1, windowDays: 0 });
    for (const bad of [null, [], {}, { pool: '1' }, { pool: -1 }, { pool: NaN }]) expect(parsePool(bad)).toBeNull();
  });
  it('parseOwner needs the customer id and both wallet figures', () => {
    const ok = { user: { id: 'u1' }, wallet: { usable: 1, withdrawReserve: 2, bookingReserve: 0 } };
    expect(parseOwner(ok)?.userId).toBe('u1');
    expect(parseOwner({ ...ok, user: {} })).toBeNull();
    expect(parseOwner({ ...ok, wallet: { usable: 1 } })).toBeNull();
    expect(parseOwner(null)).toBeNull();
  });
  it('cardLines lists card sources that hold money, named like the rest of the admin', () => {
    const t = (k: string, v?: Record<string, string | number>) => `${k}|${JSON.stringify(v ?? {})}`;
    const lines = cardLines(
      {
        sources: [
          { key: 'card:a', kind: 'card', card: { brand: 'visa', last4: '4242' }, available: 20 },
          { key: 'card:b', kind: 'card', card: { brand: 'visa', last4: '0001' }, available: 0 },
          { key: 'paynow', kind: 'paynow', available: 99 },
        ],
      },
      t,
      'Unknown card',
    );
    expect(lines).toHaveLength(1);
    expect(lines[0].available).toBe(20);
    expect(lines[0].label).toContain('4242');
    // a malformed card field is skipped, never thrown on
    const odd = cardLines(
      {
        sources: [
          { key: 'a', kind: 'card', card: { brand: 42, last4: '4242' }, available: 5 },
          { key: 'b', kind: 'card', card: { brand: 'visa', last4: 1234 }, available: 5 },
          { key: 'c', kind: 'card', card: { brand: 'visa', last4: '9999' }, available: 5 },
        ],
      },
      t,
      'Unknown card',
    );
    expect(odd).toHaveLength(1);
    expect(odd[0].label).toContain('9999');
    expect(cardLines(null, t, 'x')).toEqual([]);
    expect(cardLines({ sources: 'no' }, t, 'x')).toEqual([]);
  });
});
