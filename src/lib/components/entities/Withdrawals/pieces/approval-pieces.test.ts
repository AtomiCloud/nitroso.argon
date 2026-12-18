import { describe, expect, it } from 'vitest';
import type { WithdrawalRes } from '$lib/api/core/data-contracts';
import { WID, WITHDRAWALS, failedPayout } from '$lib/api/pieces-mock/fixtures';
import { ApprovalSafety, type ApprovalStorage } from '../approval';
import { piecesApprovalPolicy } from './legs';

function memoryStorage(): ApprovalStorage {
  const d = new Map<string, string>();
  return { getItem: k => d.get(k) ?? null, setItem: (k, v) => void d.set(k, v), removeItem: k => void d.delete(k) };
}
const fresh = (id: string) => WITHDRAWALS[id]();
let seq = 0;
const make = (w: WithdrawalRes, storage: ApprovalStorage | null = memoryStorage()) => {
  // a unique id per test keeps the module-level state store from leaking between tests
  const clone = structuredClone(w);
  clone.principal.id = `${w.principal.id}-${++seq}`;
  return { w: clone, safety: new ApprovalSafety<WithdrawalRes>(clone.principal.id, storage, piecesApprovalPolicy) };
};

describe('ApprovalSafety with the Pieces policy (393 locking, per withdrawal)', () => {
  it('can submit a fresh Pending withdrawal, and begin() locks it', () => {
    const { w, safety } = make(fresh(WID.mixed));
    expect(safety.canSubmit(w)).toBe(true);
    expect(safety.begin(w)).toBe(true);
    expect(safety.state).toBe('submitting');
    expect(safety.canSubmit(w)).toBe(false);
    expect(safety.begin(w)).toBe(false);
  });

  it('cannot submit an unverified withdrawal', () => {
    const { w, safety } = make(fresh(WID.unverified));
    expect(safety.canSubmit(w)).toBe(false);
    expect(safety.begin(w)).toBe(false);
  });

  it('after a lost response the lock lifts only if a fresh GET proves nothing started', async () => {
    const { w, safety } = make(fresh(WID.mixed));
    safety.begin(w);
    safety.fail();
    expect(safety.state).toBe('unknown');
    expect(safety.canSubmit(w)).toBe(false);

    // the fresh GET shows the payments HAVE started: stays blocked
    const started = structuredClone(w);
    started.principal.status = { status: 'Processing' };
    for (const l of started.legs!) {
      l.status = 'Processing';
      l.executable = false;
    }
    const r1 = await safety.refresh(async () => started);
    expect(r1).not.toBeNull();
    expect(safety.state).toBe('blocked');
    expect(safety.canSubmit(started)).toBe(false);
  });

  it('a fresh GET that shows nothing started unlocks', async () => {
    const { w, safety } = make(fresh(WID.mixed));
    safety.begin(w);
    safety.fail();
    expect(await safety.refresh(async () => structuredClone(w))).not.toBeNull();
    expect(safety.state).toBe('ready');
  });

  it('a fresh GET that shows every leg started stays blocked; a definitively failed payout leaves it open to retry', async () => {
    const { w, safety } = make(fresh(WID.mixed));
    safety.begin(w);
    safety.fail();
    const allStarted = structuredClone(w);
    allStarted.legs![0].status = 'Processing';
    allStarted.legs![0].executable = false;
    allStarted.legs![0].refund = {
      paymentIntentId: 'i',
      airwallexRefundId: 'rf',
      amount: 20,
      status: 'Created',
      createdAt: '2026-12-18T03:20:00Z',
    };
    allStarted.legs![1].status = 'Processing';
    allStarted.legs![1].executable = false;
    allStarted.legs![1].payout = {
      ...failedPayout,
      definitivelyFailed: false,
      gatewayStatus: 'PROCESSING',
      lastError: null,
    };
    await safety.refresh(async () => allStarted);
    expect(safety.state).toBe('blocked');
    const retry = structuredClone(w);
    retry.legs![1].payout = failedPayout;
    await safety.refresh(async () => retry);
    expect(safety.state).toBe('ready');
  });

  it('an unreadable, partial or foreign reload keeps it locked', async () => {
    const { w, safety } = make(fresh(WID.mixed));
    safety.begin(w);
    safety.fail();
    expect(await safety.refresh(async () => ({ principal: w.principal }))).toBeNull();
    expect(safety.state).toBe('unknown');
    const other = structuredClone(w);
    other.principal.id = 'someone-else';
    expect(await safety.refresh(async () => other)).toBeNull();
    expect(safety.state).toBe('unknown');
    expect(
      await safety.refresh(async () => {
        throw new Error('offline');
      }),
    ).toBeNull();
    expect(safety.state).toBe('unknown');
  });

  it('fails closed with no storage', () => {
    const { w, safety } = make(fresh(WID.mixed), null);
    expect(safety.begin(w)).toBe(false);
    expect(safety.state).toBe('unknown');
  });
});
