import { describe, expect, it } from 'vitest';
import type { CardRefundPreviewRes, WithdrawalLegRes, WithdrawalRes } from '$lib/api/core/data-contracts';
import {
  CARD_RAIL_DAYS,
  cardDeadline,
  legacyLines,
  listDeadline,
  listLines,
  listMoney,
  maskPhone,
  piecesCardDeadline,
  relativeAge,
  sortPendingFirst,
} from './list-card';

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

describe('cardDeadline', () => {
  it('uses the OLDEST top-up and the 177-day card rail (180 - 3 safety days)', () => {
    expect(CARD_RAIL_DAYS).toBe(177);
    const d = cardDeadline([daysAgo(100), daysAgo(170)], CARD_RAIL_DAYS, NOW)!;
    expect(d.daysLeft).toBe(7);
    expect(d.urgent).toBe(false);
    expect(d.at).toBe(new Date(Date.parse(daysAgo(170)) + 177 * 86_400_000).toISOString());
  });
  it('is red below 7 days, closed at or after the deadline', () => {
    expect(cardDeadline([daysAgo(171)], CARD_RAIL_DAYS, NOW)).toMatchObject({
      daysLeft: 6,
      urgent: true,
      closed: false,
    });
    expect(cardDeadline([daysAgo(177)], CARD_RAIL_DAYS, NOW)).toMatchObject({
      daysLeft: 0,
      urgent: true,
      closed: true,
    });
    expect(cardDeadline([daysAgo(200)], CARD_RAIL_DAYS, NOW)).toMatchObject({ closed: true, urgent: true });
  });
  it('judges urgency on the unrounded time: 6.5 days left is red, exactly 7 is not', () => {
    const at = (daysLeft: number) => new Date(NOW.getTime() - (177 - daysLeft) * 86_400_000).toISOString();
    expect(cardDeadline([at(6.5)], 177, NOW)).toMatchObject({ daysLeft: 7, urgent: true });
    expect(cardDeadline([at(7)], 177, NOW)).toMatchObject({ daysLeft: 7, urgent: false });
  });
  it('rounds partial days up and ignores unusable dates', () => {
    const d = cardDeadline([new Date(NOW.getTime() - 175.5 * 86_400_000).toISOString(), 'nope', null], 177, NOW)!;
    expect(d.daysLeft).toBe(2);
    expect(cardDeadline(['nope', undefined], 177, NOW)).toBeNull();
    expect(cardDeadline([], 177, NOW)).toBeNull();
  });
});

describe('piecesCardDeadline', () => {
  it('counts only Pending card legs of a Pending withdrawal', () => {
    expect(piecesCardDeadline(piecesWithdrawal([cardLeg({}, 173)]), NOW)).toMatchObject({ daysLeft: 4, urgent: true });
    expect(piecesCardDeadline(piecesWithdrawal([cardLeg({ status: 'Completed' }, 173)]), NOW)).toBeNull();
    expect(piecesCardDeadline(piecesWithdrawal([payNowLeg()]), NOW)).toBeNull();
    // a Processing withdrawal can still hold a Pending card leg: it keeps its countdown
    expect(piecesCardDeadline(piecesWithdrawal([cardLeg({}, 173)], 'Processing'), NOW)).toMatchObject({
      daysLeft: 4,
      urgent: true,
    });
  });
  it('takes the earliest window over several card legs', () => {
    const w = piecesWithdrawal([cardLeg({ id: 'a' }, 60), cardLeg({ id: 'b' }, 172)]);
    expect(piecesCardDeadline(w, NOW)?.daysLeft).toBe(5);
  });
  it('a leg zinc flagged railChanged is closed', () => {
    expect(piecesCardDeadline(piecesWithdrawal([cardLeg({ railChanged: true }, 10)]), NOW)).toMatchObject({
      closed: true,
      urgent: true,
    });
  });
});

describe('legacy card deadline', () => {
  const preview = (topUps: [string, string?][]): CardRefundPreviewRes =>
    ({
      withdrawalId: 'w-2',
      gross: 20,
      fee: 0,
      net: 20,
      fragments: topUps.map(([topUpAt, source], i) => ({
        paymentId: `p${i}`,
        paymentRef: `ref${i}`,
        topUpAt,
        amount: 10,
        source,
      })),
    }) as CardRefundPreviewRes;
  const legacy = (method: string, status = 'Pending') =>
    ({
      principal: { id: 'w-2', createAt: daysAgo(2), status: { status }, record: { amount: 20, method } },
      user: { id: 'u' },
      wallet: { id: 'w' },
      refunds: [],
    }) as unknown as WithdrawalRes;

  it('uses the 180-day refund window from the card payments only', () => {
    const w = legacy('CardRefund');
    expect(listDeadline(w, preview([[daysAgo(176)]]), NOW)?.daysLeft).toBe(4);
    // a PayNow payment cannot be refunded to a card: it does not start a window
    expect(
      listDeadline(
        w,
        preview([
          [daysAgo(176), 'pay_now'],
          [daysAgo(10), 'card'],
        ]),
        NOW,
      )?.daysLeft,
    ).toBe(170);
    expect(listDeadline(w, null, NOW)).toBeNull();
    expect(listDeadline(legacy('PayNow'), preview([[daysAgo(176)]]), NOW)).toBeNull();
  });
});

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

describe('sortPendingFirst', () => {
  const row = (id: string, status: string, ago: number) => ({ id, status: { status }, createAt: daysAgo(ago) });
  it('Pending oldest first, then the rest newest first', () => {
    const out = sortPendingFirst([
      row('c', 'Completed', 1),
      row('p2', 'Pending', 1),
      row('r', 'Rejected', 5),
      row('p1', 'Pending', 3),
    ]);
    expect(out.map(r => r.id)).toEqual(['p1', 'p2', 'c', 'r']);
  });
  it('does not change its input', () => {
    const input = [row('a', 'Completed', 1), row('b', 'Pending', 2)];
    sortPendingFirst(input);
    expect(input.map(r => r.id)).toEqual(['a', 'b']);
  });
});

describe('legs of a new-style withdrawal', () => {
  const w = piecesWithdrawal([cardLeg({}, 100), payNowLeg()]);
  it('summarises the card leg and the PayNow leg', () => {
    const lines = listLines(w, null);
    expect(lines).toHaveLength(2);
    expect(lines[0]).toMatchObject({ rail: 'Card', cardLabel: 'Visa •••• 4242', amount: 49, gross: 50, fee: 1 });
    expect(lines[0].slices[0].pieceCreatedAt).toBe(daysAgo(100));
    expect(lines[1]).toMatchObject({ rail: 'PayNow', payee: 'Test Payee', phoneMasked: '•••• 4567', amount: 29.5 });
  });
  it('never carries a full phone number', () => {
    expect(JSON.stringify(listLines(w, null))).not.toContain('9123');
  });
  it('totals come from the legs', () => {
    expect(listMoney(w)).toEqual({ amount: 80, fee: 1.5, net: 78.5 });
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
    expect(listMoney(w)).toEqual({ amount: 40, fee: null, net: null });
  });
  it('PayNow with a known fee gives the net', () => {
    const w = base({ amount: 40, method: 'PayNow', payNowNumber: '91234567' }, { payout: { fee: 0.5 } });
    expect(listMoney(w)).toEqual({ amount: 40, fee: 0.5, net: 39.5 });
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
