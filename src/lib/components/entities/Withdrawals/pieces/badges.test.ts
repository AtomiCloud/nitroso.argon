import { describe, expect, it } from 'vitest';
import { PIECES } from '$lib/api/pieces-mock/fixtures';
import { blockedReasonKey, cardLabel, payNowReasonKey, pieceBadges, PAYNOW_REASONS } from './badges';

describe('badges', () => {
  it('card piece: "Visa •••• 4242 — refunds to this card"', () => {
    const [b] = pieceBadges(PIECES.card);
    expect(b).toMatchObject({ kind: 'card', key: 'withdrawals.pieces.badge.card', values: { card: 'Visa •••• 4242' } });
  });
  it('PayNow piece: PayNow with a plain-words reason', () => {
    const [b] = pieceBadges(PIECES.payNow);
    expect(b).toMatchObject({ kind: 'payNow', reasonKey: 'withdrawals.pieces.reason.paynow_deposit' });
  });
  it('too_old card piece goes by PayNow with the too_old reason (no card badge)', () => {
    const kinds = pieceBadges(PIECES.old).map(b => b.kind);
    expect(kinds).toEqual(['payNow']);
    expect(payNowReasonKey(PIECES.old.payNowReason)).toBe('withdrawals.pieces.reason.too_old');
  });
  it('no_refund_room piece shows a card part and a PayNow part', () => {
    const b = pieceBadges(PIECES.room);
    expect(b.map(x => x.kind)).toEqual(['card', 'payNow']);
    expect(b[1]).toMatchObject({ reasonKey: 'withdrawals.pieces.reason.no_refund_room', amount: 20 });
  });
  it('promo piece: "Not withdrawable (promo credit)"', () => {
    const [b] = pieceBadges(PIECES.promo);
    expect(b).toMatchObject({ kind: 'blocked', key: 'withdrawals.pieces.blocked.promo' });
  });
  it('every contract reason has a key; unknown reasons fall back', () => {
    for (const r of PAYNOW_REASONS) expect(payNowReasonKey(r)).toBe(`withdrawals.pieces.reason.${r}`);
    expect(payNowReasonKey('brand_new')).toBe('withdrawals.pieces.reason.unknown');
    expect(blockedReasonKey('brand_new')).toBe('withdrawals.pieces.blocked.unknown');
    expect(blockedReasonKey('paynow_disabled')).toBe('withdrawals.pieces.blocked.paynow_disabled');
  });
  it('cardLabel handles known, unknown and missing brands', () => {
    expect(cardLabel({ brand: 'mastercard', last4: '5100' })).toBe('Mastercard •••• 5100');
    expect(cardLabel({ brand: 'wacky', last4: '1' })).toBe('Wacky •••• 1');
    expect(cardLabel(null)).toBe('');
  });
});
