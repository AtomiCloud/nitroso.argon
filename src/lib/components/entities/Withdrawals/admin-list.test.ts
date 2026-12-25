import { describe, expect, it } from 'vitest';
import type { AdminWithdrawalListRowRes } from '$lib/api/core/data-contracts';
import {
  ADMIN_PAGE_SIZE,
  adminListQuery,
  deadlineView,
  pageToClamp,
  parseAdminList,
  rowActions,
  rowChips,
  rowLines,
  withFresh,
  withPrincipal,
} from './admin-list';

const NOW = new Date('2026-12-22T12:00:00Z');
const ago = (d: number) => new Date(NOW.getTime() - d * 86_400_000).toISOString();

const base = (over: Record<string, unknown> = {}): AdminWithdrawalListRowRes =>
  ({
    principal: {
      id: 'w-1',
      createAt: ago(1),
      status: { status: 'Pending' },
      record: { amount: 100, method: 'Pieces', payNowNumber: null },
      flow: 'Pieces',
    },
    user: { id: 'user-1', username: 'testuser' },
    walletId: 'wallet-1',
    amount: 100,
    fee: 2.5,
    net: 97.5,
    legs: [],
    refunds: [],
    plannedCards: [],
    deadline: null,
    flags: [],
    ...over,
  }) as unknown as AdminWithdrawalListRowRes;

const cardLeg = (id: string, brand: string, last4: string | null, net: number, over = {}) => ({
  id,
  rail: 'Card',
  status: 'Pending',
  absorbedByFee: false,
  gross: net,
  fee: 0,
  net,
  card: { brand, last4 },
  slices: [{ lotId: `lot-${id}`, amount: net, source: 'Card', pieceCreatedAt: ago(100) }],
  ...over,
});

describe('adminListQuery', () => {
  const q = (s: string, search?: string) => adminListQuery(new URL(`https://example.test/withdrawals?${s}`), search);
  it('is the first page of 50 with no filters', () => {
    expect(q('')).toEqual({ Limit: ADMIN_PAGE_SIZE, Skip: 0 });
    expect(ADMIN_PAGE_SIZE).toBe(50);
  });
  it('maps the page, the filters and the search', () => {
    expect(q('page=3&status=Completed&userId=%20u1%20&min=5&max=9.5&after=01-12-2026&id=x', ' ali ')).toEqual({
      Limit: 50,
      Skip: 100,
      Status: 'Completed',
      UserId: 'u1',
      Min: 5,
      Max: 9.5,
      After: '01-12-2026',
      Q: 'ali',
      Id: 'x',
    });
  });
  it('inProgress replaces the status; a bad page is page 1', () => {
    expect(q('inProgress=true&status=Pending&page=zero')).toEqual({ Limit: 50, Skip: 0, InProgress: true });
  });
});

describe('parseAdminList', () => {
  const page = { total: 1, limit: 50, skip: 0, rows: [base()] };
  it('accepts a list', () => expect(parseAdminList(page)).toBe(page));
  it('refuses anything partial', () => {
    expect(parseAdminList(null)).toBeNull();
    expect(parseAdminList({ total: 1 })).toBeNull();
    expect(parseAdminList({ ...page, rows: [{ ...base(), user: null }] })).toBeNull();
    expect(parseAdminList({ ...page, rows: [{ ...base(), legs: undefined }] })).toBeNull();
    expect(parseAdminList({ ...page, total: 'x' })).toBeNull();
  });
});

describe('rowChips: a part held to be paid by hand', () => {
  it('is marked held, and stale after a day; a part nobody holds is not marked', () => {
    const row = base({
      legs: [
        cardLeg('a', 'visa', '4242', 30, { handHeld: true, handHeldBy: 'admin-1', handHeldAt: ago(0.1) }),
        cardLeg('b', 'visa', '1111', 20, { handHeld: true, handHeldBy: 'admin-1', handHeldAt: ago(3) }),
        cardLeg('c', 'visa', '2222', 10),
      ],
    });
    expect(rowChips(row, NOW).map(c => c.held)).toEqual(['held', 'stale', undefined]);
  });
});

describe('rowChips', () => {
  it('a new-style row has one chip per leg: card brand ••last4 + net, PayNow ••last4 + net', () => {
    const row = base({
      legs: [
        cardLeg('a', 'visa', '4242', 58.5),
        cardLeg('b', 'mastercard', '5555', 39),
        {
          ...cardLeg('c', '', null, 20),
          rail: 'PayNow',
          card: null,
          payNow: { fullName: 'Test Payee', phone: '+65-91234567' },
        },
      ],
    });
    expect(rowChips(row).map(c => [c.label, c.amount])).toEqual([
      ['Visa ••4242', 58.5],
      ['Mastercard ••5555', 39],
      ['PayNow ••4567', 20],
    ]);
  });
  it('a phone wallet reads "via Google Pay" and never a device last4; fee-absorbed and moved legs have no chip', () => {
    const row = base({
      legs: [
        cardLeg('a', 'visa', '9999', 10, { via: 'googlepay' }),
        cardLeg('b', 'visa', '1111', 0, { absorbedByFee: true }),
        cardLeg('c', 'visa', '2222', 5, { status: 'SwitchedToPayNow' }),
      ],
    });
    expect(rowChips(row).map(c => c.label)).toEqual(['Visa via Google Pay']);
  });
  it('never carries a full phone number', () => {
    const row = base({
      legs: [
        { ...cardLeg('c', '', null, 20), rail: 'PayNow', card: null, payNow: { fullName: 'T', phone: '+65-91234567' } },
      ],
    });
    expect(JSON.stringify(rowChips(row))).not.toContain('9123');
  });
  it('old-style PayNow: the masked number from the record', () => {
    const row = base({
      principal: {
        id: 'w',
        createAt: ago(1),
        status: { status: 'Pending' },
        record: { amount: 40, method: 'PayNow', payNowNumber: '+6591234567' },
      },
    });
    expect(rowChips(row)).toMatchObject([{ rail: 'PayNow', label: 'PayNow ••4567', amount: 40 }]);
  });
  it('old-style card: the planned cards, or one chip for refunds already made', () => {
    const principal = {
      id: 'w',
      createAt: ago(1),
      status: { status: 'Pending' },
      record: { amount: 30, method: 'CardRefund' },
    };
    const planned = [
      {
        paymentId: 'p1',
        paymentRef: 'A',
        topUpAt: ago(50),
        amount: 20,
        card: { brand: 'visa', last4: '4242' },
        source: 'card',
      },
      {
        paymentId: 'p2',
        paymentRef: 'B',
        topUpAt: ago(40),
        amount: 10,
        card: { brand: 'visa', last4: '1111' },
        source: 'card',
      },
    ];
    expect(rowChips(base({ principal, plannedCards: planned })).map(c => [c.label, c.amount])).toEqual([
      ['Visa ••4242', 20],
      ['Visa ••1111', 10],
    ]);
    const refunds = [
      { paymentIntentId: 'i1', amount: 20, status: 'Settled' },
      { paymentIntentId: 'i2', amount: 10, status: 'Created' },
    ];
    expect(rowChips(base({ principal, refunds }))).toMatchObject([{ label: 'Card ×2', amount: 30 }]);
  });
  it('old style: a refund the card refused (Failed) is not counted as a card refund', () => {
    const principal = {
      id: 'w',
      status: { status: 'Pending' },
      record: { amount: 60, method: 'CardRefund' },
      flow: 'Legacy',
    };
    const refunds = [
      { paymentIntentId: 'i1', amount: 30, status: 'Failed' },
      { paymentIntentId: 'i2', amount: 30, status: 'Settled' },
    ];
    expect(rowChips(base({ principal, refunds }))).toMatchObject([{ label: 'Card', amount: 30 }]);
  });
  it('old style: planned cards are marked as an estimate, real legs are not', () => {
    const principal = {
      id: 'w',
      status: { status: 'Pending' },
      record: { amount: 20, method: 'CardRefund' },
      flow: 'Legacy',
    };
    const planned = [
      { paymentId: 'p1', paymentRef: 'A', topUpAt: ago(10), amount: 20, card: { brand: 'visa', last4: '4242' } },
    ];
    expect(rowChips(base({ principal, plannedCards: planned })).every(c => c.estimate === true)).toBe(true);
    expect(rowChips(base({ legs: [cardLeg('l1', 'visa', '4242', 20)] })).some(c => c.estimate)).toBe(false);
  });
});

describe('rowLines', () => {
  it('new style: a line per leg with the top-up date and the masked phone', () => {
    const row = base({
      legs: [
        cardLeg('a', 'visa', '4242', 58.5),
        {
          ...cardLeg('c', '', null, 20),
          rail: 'PayNow',
          card: null,
          payNow: { fullName: 'Test Payee', phone: '+65-91234567' },
        },
      ],
    });
    const lines = rowLines(row);
    expect(lines).toHaveLength(2);
    expect(lines[0]).toMatchObject({ cardLabel: 'Visa •••• 4242' });
    expect(lines[0].slices[0].pieceCreatedAt).toBe(ago(100));
    expect(lines[1]).toMatchObject({ payee: 'Test Payee', phoneMasked: '•••• 4567' });
  });
  it('old-style card: the planned cards with their top-up dates', () => {
    const principal = {
      id: 'w',
      createAt: ago(1),
      status: { status: 'Pending' },
      record: { amount: 20, method: 'CardRefund' },
    };
    const lines = rowLines(
      base({
        principal,
        plannedCards: [
          {
            paymentId: 'p1',
            paymentRef: 'A',
            topUpAt: ago(50),
            amount: 20,
            card: { brand: 'visa', last4: '4242' },
            source: 'card',
          },
        ],
      }),
    );
    expect(lines).toMatchObject([{ cardLabel: 'Visa •••• 4242', amount: 20, topUpAt: ago(50) }]);
  });
});

describe('deadlineView', () => {
  const d = (daysLeft: number) => ({
    at: new Date(NOW.getTime() + daysLeft * 86_400_000).toISOString(),
    daysLeft: 99,
    urgent: false,
    closed: false,
    windowDays: 177,
    basis: 'pieces',
  });
  it('counts down from the deadline, not from the read', () => {
    expect(deadlineView(d(4), NOW)).toMatchObject({ days: 4, urgent: true, closed: false });
    expect(deadlineView(d(7), NOW)).toMatchObject({ days: 7, urgent: false });
    expect(deadlineView(d(6.5), NOW)).toMatchObject({ days: 7, urgent: true });
    expect(deadlineView(d(-1), NOW)).toMatchObject({ days: 0, urgent: true, closed: true });
    expect(deadlineView(d(77), NOW)).toMatchObject({ days: 77, urgent: false });
  });
  it("keeps zinc's closed flag: a leg that left the card rail is closed whatever its date says", () => {
    // zinc: closed + urgent, but `at` is still 90 days ahead
    const v = deadlineView({ ...d(90), closed: true, urgent: true }, NOW);
    expect(v).toMatchObject({ closed: true, urgent: true, closedEarly: true, days: 0 });
    // time ran out: closed, but the date is a real, past one
    expect(deadlineView(d(-1), NOW)).toMatchObject({ closed: true, closedEarly: false });
    // an open window has no early close
    expect(deadlineView(d(77), NOW)).toMatchObject({ closed: false, closedEarly: false });
  });
  it("keeps zinc's urgent flag even when the date alone would not be urgent", () => {
    expect(deadlineView({ ...d(30), urgent: true }, NOW)).toMatchObject({ urgent: true, closed: false, days: 30 });
  });
  it('null when there is none', () => {
    expect(deadlineView(null, NOW)).toBeNull();
    expect(deadlineView({ ...d(1), at: 'nope' }, NOW)).toBeNull();
  });
});

describe('rowActions', () => {
  it('Approve only for an old-style Pending withdrawal of an admin', () => {
    const classic = base({
      principal: { id: 'w', status: { status: 'Pending' }, record: { amount: 1, method: 'PayNow' } },
    });
    expect(rowActions(classic, true).approve).toBe(true);
    expect(rowActions(classic, false).approve).toBe(false);
    expect(rowActions(base(), true).approve).toBe(false);
    const done = base({
      principal: { id: 'w', status: { status: 'Completed' }, record: { amount: 1, method: 'PayNow' } },
    });
    expect(rowActions(done, true).approve).toBe(false);
  });
  it('"Approve & pay" only for a new-style Pending withdrawal of an admin', () => {
    expect(rowActions(base(), true)).toMatchObject({ approve: false, approvePieces: true });
    expect(rowActions(base(), false).approvePieces).toBe(false);
    const done = base({ principal: { ...base().principal, status: { status: 'Completed' } } });
    expect(rowActions(done, true).approvePieces).toBe(false);
    const classic = base({
      principal: { id: 'w', status: { status: 'Pending' }, record: { amount: 1, method: 'PayNow' } },
    });
    expect(rowActions(classic, true).approvePieces).toBe(false);
  });
});

describe('withPrincipal', () => {
  it('swaps one principal in place', () => {
    const rows = [base(), base({ principal: { ...base().principal, id: 'w-2' } })];
    const next = withPrincipal(rows, { ...rows[1].principal, status: { status: 'Processing' } });
    expect(next[0]).toBe(rows[0]);
    expect(next[1].principal.status.status).toBe('Processing');
  });
});

describe('withFresh', () => {
  it('lays a fresh read over the row: principal, legs, refunds and the money that follows', () => {
    const rows = [
      base({ legs: [cardLeg('l1', 'visa', '4242', 50, { fee: 1 })], fee: 1, net: 49 }),
      base({ principal: { ...base().principal, id: 'w-2' } }),
    ];
    const legs = [
      cardLeg('l1', 'visa', '4242', 49, { fee: 1, status: 'Settled' }),
      cardLeg('l2', 'visa', '1111', 30, { fee: 0.5 }),
    ];
    const next = withFresh(rows, {
      principal: { ...rows[0].principal, status: { status: 'Processing' } },
      legs,
      refunds: [],
    } as never);
    expect(next[1]).toBe(rows[1]);
    expect(next[0].principal.status.status).toBe('Processing');
    expect(next[0].legs.map(l => l.status)).toEqual(['Settled', 'Pending']);
    expect(next[0].fee).toBe(1.5);
    expect(next[0].net).toBe(79);
  });
  it('keeps the loaded money when the read has no legs', () => {
    const rows = [base()];
    expect(withFresh(rows, { principal: rows[0].principal, legs: [], refunds: [] } as never)[0]).toMatchObject({
      fee: 2.5,
      net: 97.5,
    });
  });
});

describe('pageToClamp', () => {
  it('goes back to the last page when the page shown is past the end', () => {
    expect(pageToClamp(50, 0, 2)).toBe(1); // 51 -> 50 rows, page 2 now empty
    expect(pageToClamp(100, 0, 3)).toBe(2);
    expect(pageToClamp(120, 0, 9)).toBe(3);
  });
  it('stays when there are rows, nothing at all, or the page is in range', () => {
    expect(pageToClamp(100, 50, 2)).toBeNull();
    expect(pageToClamp(0, 0, 1)).toBeNull();
    expect(pageToClamp(0, 0, 3)).toBeNull();
    expect(pageToClamp(30, 0, 1)).toBeNull();
  });
});
