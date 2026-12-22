import { describe, expect, it } from 'vitest';
import type { CardRefundPreviewRes, WithdrawalLegRes, WithdrawalRes } from '$lib/api/core/data-contracts';
import { legacyLines, maskPhone, piecesLines, relativeAge } from './list-card';

const NOW = new Date('2026-12-22T12:00:00Z');
const daysAgo = (n: number, from = NOW) => new Date(from.getTime() - n * 86_400_000).toISOString();

const cardLeg = (over: Partial<WithdrawalLegRes> = {}, topUpAgo = 100): WithdrawalLegRes =>
  ({
    id: 'leg-card',
    rail: 'Card',
    status: 'Pending',
    absorbedByFee: false,
    gross: 50,
    fee: 1,
    net: 49,
    verified: true,
    card: { brand: 'visa', last4: '4242' },
    slices: [{ lotId: 'lot-1', amount: 50, source: 'Card', pieceCreatedAt: daysAgo(topUpAgo) }],
    definitivelyFailed: false,
    postSettlementFailure: false,
    executable: true,
    ...over,
  }) as WithdrawalLegRes;

const payNowLeg = (): WithdrawalLegRes =>
  ({
    id: 'leg-pn',
    rail: 'PayNow',
    status: 'Pending',
    absorbedByFee: false,
    gross: 30,
    fee: 0.5,
    net: 29.5,
    verified: true,
    slices: [{ lotId: 'lot-2', amount: 30, source: 'PayNow', pieceCreatedAt: daysAgo(10) }],
    definitivelyFailed: false,
    postSettlementFailure: false,
    executable: true,
    payNow: { fullName: 'Test Payee', phone: '+65 9123 4567' },
  }) as WithdrawalLegRes;

const piecesWithdrawal = (legs: WithdrawalLegRes[], status = 'Pending'): WithdrawalRes =>
  ({
    principal: {
      id: 'w-1',
      createAt: daysAgo(1),
      status: { status },
      flow: 'Pieces',
      record: { amount: legs.reduce((s, l) => s + l.gross, 0), method: 'Pieces' },
    },
    user: { id: 'user-1', username: 'testuser' },
    wallet: { id: 'wallet-1', usable: 0, withdrawReserve: 80, bookingReserve: 0 },
    refunds: [],
    legs,
  }) as unknown as WithdrawalRes;

describe('maskPhone', () => {
  it('keeps the last 4 digits only', () => {
    expect(maskPhone('+65 9123 4567')).toBe('•••• 4567');
    expect(maskPhone('91234567')).toBe('•••• 4567');
    expect(maskPhone('+65-9123-4567')).not.toContain('9123');
    expect(maskPhone('12')).toBe('••••');
    expect(maskPhone('')).toBe('');
    expect(maskPhone(null)).toBe('');
  });
});

describe('relativeAge', () => {
  it('picks the unit', () => {
    expect(relativeAge(daysAgo(0), NOW)).toEqual({ unit: 'justNow' });
    expect(relativeAge(new Date(NOW.getTime() - 5 * 60_000).toISOString(), NOW)).toEqual({ unit: 'minutes', value: 5 });
    expect(relativeAge(new Date(NOW.getTime() - 3 * 3_600_000).toISOString(), NOW)).toEqual({
      unit: 'hours',
      value: 3,
    });
    expect(relativeAge(daysAgo(4), NOW)).toEqual({ unit: 'days', value: 4 });
    expect(relativeAge(new Date(NOW.getTime() + 60_000).toISOString(), NOW)).toEqual({ unit: 'justNow' });
    expect(relativeAge('bad', NOW)).toBeNull();
  });
});

describe('legs of a new-style withdrawal', () => {
  const w = piecesWithdrawal([cardLeg({}, 100), payNowLeg()]);
  it('summarises the card leg and the PayNow leg', () => {
    const lines = piecesLines(w);
    expect(lines).toHaveLength(2);
    expect(lines[0]).toMatchObject({ rail: 'Card', cardLabel: 'Visa •••• 4242', amount: 49, gross: 50, fee: 1 });
    expect(lines[0].slices[0].pieceCreatedAt).toBe(daysAgo(100));
    expect(lines[1]).toMatchObject({ rail: 'PayNow', payee: 'Test Payee', phoneMasked: '•••• 4567', amount: 29.5 });
  });
  it('never carries a full phone number', () => {
    expect(JSON.stringify(piecesLines(w))).not.toContain('9123');
  });
});

describe('old-style withdrawals', () => {
  const base = (record: object, extra: object = {}) =>
    ({
      principal: { id: 'w-3', createAt: daysAgo(1), status: { status: 'Pending' }, record, ...extra },
      user: { id: 'u' },
      wallet: { id: 'w' },
      refunds: [],
    }) as unknown as WithdrawalRes;
  it('PayNow: payee name and masked number', () => {
    const w = base({ amount: 40, method: 'PayNow', payNowNumber: '+6591234567' }, { payeeName: 'Test Payee' });
    expect(legacyLines(w, null)).toMatchObject([
      { rail: 'PayNow', payee: 'Test Payee', phoneMasked: '•••• 4567', amount: 40 },
    ]);
  });
  it('card refund not started yet: the planned refunds, with the not-a-card flag', () => {
    const w = base({ amount: 30, method: 'CardRefund' });
    const preview = {
      withdrawalId: 'w-3',
      gross: 30,
      fee: 0,
      net: 30,
      fragments: [
        {
          paymentId: 'p1',
          paymentRef: 'abc',
          topUpAt: daysAgo(30),
          amount: 20,
          card: { brand: 'visa', last4: '1111' },
          source: 'card',
        },
        { paymentId: 'p2', paymentRef: 'def', topUpAt: daysAgo(31), amount: 10, source: 'pay_now' },
      ],
    } as CardRefundPreviewRes;
    const lines = legacyLines(w, preview);
    expect(lines.map(l => [l.cardLabel, l.amount, l.notCard])).toEqual([
      ['Visa •••• 1111', 20, false],
      [null, 10, true],
    ]);
  });
  it('card refund already started: the refunds zinc made', () => {
    const w = base({ amount: 30, method: 'CardRefund' });
    w.refunds = [{ paymentIntentId: 'int_abcdefghijklmnop', amount: 30, status: 'Settled', createdAt: daysAgo(1) }];
    expect(legacyLines(w, null)).toMatchObject([{ rail: 'Card', amount: 30, refundStatus: 'Settled' }]);
  });
});
