import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  sampleCardLeg,
  samplePayNowLeg,
  samplePrincipal,
  sampleWithdrawal,
  SOURCE_REF,
  failedPayout,
  WID,
} from '$lib/api/pieces-mock/fixtures';
import { DAY_MS, createWaitingObserver, legWaiting, refundWaiting, withdrawalWaiting } from './waiting';

const NOW = Date.parse('2026-12-20T19:00:00Z');
const refund = (age: number) => ({
  paymentIntentId: 'pi1',
  airwallexRefundId: 'ref1',
  amount: 20,
  status: 'Created',
  createdAt: new Date(NOW - age).toISOString(),
});
const payNow = () =>
  sampleWithdrawal(samplePrincipal(WID.singlePayNow, { status: { status: 'Processing' }, source: SOURCE_REF.payNow }), [
    samplePayNowLeg({
      status: 'Processing',
      payout: {
        ...failedPayout,
        gatewayStatus: 'PROCESSING',
        transferId: 'tr_waiting',
        confirmationNumber: 'tr_waiting',
        definitivelyFailed: false,
        lastError: null,
      },
    }),
  ]);
beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
});
afterEach(() => {
  vi.useRealTimers();
});

describe('honest waiting windows', () => {
  it('card sent an hour ago is static until sent + 15 days', () => {
    const wait = refundWaiting(refund(3_600_000))!;
    expect(wait.spinning).toBe(false);
    expect(wait.overdue).toBe(false);
    expect(Date.parse(wait.expectedBy!)).toBe(NOW - 3_600_000 + 15 * DAY_MS);
  });
  it('prompts only after fifteen full days, including the exact boundary', () => {
    expect(refundWaiting(refund(14 * DAY_MS))?.overdue).toBe(false);
    expect(refundWaiting(refund(15 * DAY_MS))?.overdue).toBe(false);
    expect(refundWaiting(refund(15 * DAY_MS + 1))?.overdue).toBe(true);
    expect(refundWaiting(refund(16 * DAY_MS))?.overdue).toBe(true);
  });
  it('keeps each refund date, with no date for invalid or future timestamps', () => {
    const w = sampleWithdrawal(
      samplePrincipal(WID.singleCard, { status: { status: 'Processing' }, source: { key: 'card', kind: 'card' } }),
      [
        sampleCardLeg({ id: 'a', status: 'Processing', refund: refund(3_600_000) }),
        sampleCardLeg({ id: 'b', status: 'Processing', refund: refund(2 * DAY_MS) }),
      ],
    );
    const waits = withdrawalWaiting(w);
    expect(waits.map(w => w.sentAt)).toEqual([refund(3_600_000).createdAt, refund(2 * DAY_MS).createdAt]);
    expect(waits[0].expectedBy).not.toBe(waits[1].expectedBy);
    for (const createdAt of ['bad', '2027-01-01T00:00:00Z'])
      expect(refundWaiting({ ...refund(0), createdAt })?.expectedBy).toBeNull();
    expect(refundWaiting({ ...refund(0), airwallexRefundId: null })).toBeNull();
  });
  it('PayNow spins at 30 seconds, then goes calm with a prompt at 20 minutes', () => {
    const observe = createWaitingObserver();
    const w = payNow();
    observe(w);
    vi.advanceTimersByTime(30_000);
    expect(observe(w)[0]).toMatchObject({ spinning: true, overdue: false, sentAt: null, expectedBy: null });
    vi.advanceTimersByTime(19.5 * 60_000);
    expect(observe(w)[0]).toMatchObject({ spinning: false, overdue: true });
  });
  it('a new payout attempt, a new leg, or a newly processing withdrawal starts a fresh observation', () => {
    const observe = createWaitingObserver();
    const w = payNow();
    observe(w);
    vi.advanceTimersByTime(20 * 60_000);
    expect(observe(w)[0].overdue).toBe(true);
    w.legs![0].payout = {
      ...{
        ...failedPayout,
        gatewayStatus: 'PROCESSING',
        transferId: 'tr_waiting',
        confirmationNumber: 'tr_waiting',
        definitivelyFailed: false,
        lastError: null,
      },
      attempt: 2,
    };
    expect(observe(w)[0].spinning).toBe(true);
    w.principal.status.status = 'Pending';
    expect(observe(w)).toEqual([]);
    w.principal.status.status = 'Processing';
    expect(observe(w)[0].spinning).toBe(true);
  });
  it('completed, failed and needs-action states keep their existing presentation', () => {
    const w = payNow();
    w.principal.status.status = 'Completed';
    expect(withdrawalWaiting(w)).toEqual([]);
    for (const status of ['Completed', 'Failed', 'Pending'] as const)
      expect(legWaiting(sampleCardLeg({ status, refund: refund(DAY_MS) }))).toBeNull();
    expect(legWaiting(samplePayNowLeg({ status: 'Processing', postSettlementFailure: true }))).toBeNull();
  });
});
