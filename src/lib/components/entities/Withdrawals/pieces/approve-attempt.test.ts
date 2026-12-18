import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { WithdrawalRes } from '$lib/api/core/data-contracts';
import { WID, WITHDRAWALS, failedPayout } from '$lib/api/pieces-mock/fixtures';
import { ApprovalSafety } from '../approval';
import {
  attemptLegOf,
  attemptUnresolved,
  legStarted,
  readApproveAttempt,
  writeApproveAttempt,
} from './approve-attempt';
import { executableLegs, piecesApprovalPolicy, reevaluatePiecesApproval } from './legs';

const mem = () => {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (k: string): string | null => data.get(k) ?? null,
    setItem: (k: string, v: string): void => void data.set(k, v),
    removeItem: (k: string): void => void data.delete(k),
  };
};
let store: ReturnType<typeof mem>;
let seq = 0;
const fresh = (id: string): WithdrawalRes => {
  const w = WITHDRAWALS[id]();
  w.principal.id = `${id}-attempt-${++seq}`;
  return w;
};

beforeEach(() => {
  store = mem();
  vi.stubGlobal('window', { sessionStorage: store });
});
afterEach(() => {
  vi.unstubAllGlobals();
});

const submitted = (w: WithdrawalRes) => ({ legs: executableLegs(w).map(attemptLegOf) });
const started = (w: WithdrawalRes): WithdrawalRes => {
  const c = structuredClone(w);
  for (const l of c.legs!) {
    l.status = 'Processing';
    l.executable = false;
    if (l.rail === 'Card')
      l.refund = {
        paymentIntentId: 'i',
        airwallexRefundId: 'rf',
        amount: l.gross,
        status: 'Created',
        createdAt: '2026-12-18T03:20:00Z',
      };
    else l.payout = { ...failedPayout, definitivelyFailed: false, gatewayStatus: 'PROCESSING', lastError: null };
  }
  return c;
};

describe('the approve attempt is enforced by the approval policy itself, on every refresh path', () => {
  it('an unchanged snapshot never re-opens Approve: neither Refresh status nor Re-sync', async () => {
    const w = fresh(WID.mixed);
    writeApproveAttempt(w.principal.id, submitted(w));
    const safety = new ApprovalSafety<WithdrawalRes>(w.principal.id, store, piecesApprovalPolicy);
    safety.begin(w);
    safety.fail();
    await safety.refresh(async () => structuredClone(w));
    expect(safety.state).toBe('blocked');
    expect(piecesApprovalPolicy.canApprove(w)).toBe(false);
    await reevaluatePiecesApproval(w.principal.id, async () => structuredClone(w));
    expect(new ApprovalSafety<WithdrawalRes>(w.principal.id, store, piecesApprovalPolicy).canSubmit(w)).toBe(false);
    expect(readApproveAttempt(w.principal.id)).not.toBeNull();
  });

  it('it survives a reload (storage only) and a snapshot that shows the submitted legs moved on settles it', async () => {
    const w = fresh(WID.mixed);
    writeApproveAttempt(w.principal.id, submitted(w));
    expect(piecesApprovalPolicy.canApprove(structuredClone(w))).toBe(false);
    // the legs started: settled, the marker goes, and the gate decides (nothing left to pay)
    expect(piecesApprovalPolicy.canApprove(started(w))).toBe(false);
    expect(readApproveAttempt(w.principal.id)).toBeNull();
  });

  it('while ANY submitted leg still shows as submitted the attempt stays open (e.g. one leg moved, one did not)', () => {
    const w = fresh(WID.mixed);
    const attempt = submitted(w);
    const partial = structuredClone(w);
    partial.legs![0].status = 'Processing';
    partial.legs![0].executable = false;
    expect(attemptUnresolved(partial, attempt, l => l.executable)).toBe(true);
    expect(attemptUnresolved(started(w), attempt, l => l.executable)).toBe(false);
    // an unreadable / empty marker is never settled by a snapshot
    expect(attemptUnresolved(w, { legs: [] }, l => l.executable)).toBe(true);
  });

  it('no attempt on record: the ordinary gate decides', () => {
    expect(piecesApprovalPolicy.canApprove(fresh(WID.mixed))).toBe(true);
  });

  it('a start is a status that moved on or a refund / payout that now exists, not merely leaving the executable set', () => {
    const w = fresh(WID.mixed);
    const reviewed = attemptLegOf(w.legs![0]);
    expect(legStarted(w, reviewed)).toBe(false);
    const notExecutableButUntouched = structuredClone(w);
    notExecutableButUntouched.legs![0].executable = false;
    expect(legStarted(notExecutableButUntouched, reviewed)).toBe(false);
    expect(legStarted(started(w), reviewed)).toBe(true);
    expect(legStarted({ ...w, legs: [] }, reviewed)).toBe(false);
  });

  it('a retried PayNow leg (Pending, OLD failed payout) is only started once the payout attempt advances', () => {
    const w = fresh(WID.mixed);
    w.legs![1].payout = { ...failedPayout, attempt: 1 };
    const submittedRetry = attemptLegOf(w.legs![1]);
    expect(submittedRetry).toMatchObject({ attempt: 1, hadPayout: true, status: 'Pending' });
    // the old failed payout is still there: nothing happened this time
    expect(legStarted(w, submittedRetry)).toBe(false);
    const advanced = structuredClone(w);
    advanced.legs![1].payout = {
      ...failedPayout,
      attempt: 2,
      definitivelyFailed: false,
      gatewayStatus: 'PROCESSING',
      lastError: null,
    };
    expect(legStarted(advanced, submittedRetry)).toBe(true);
    // and an unchanged read of it stays unresolved
    expect(attemptUnresolved(w, { legs: [submittedRetry] }, l => l.executable)).toBe(true);
    expect(attemptUnresolved(advanced, { legs: [submittedRetry] }, () => true)).toBe(false);
  });

  it('a submitted leg MISSING from a fresh read is unresolved (fail closed), never settled', () => {
    const w = fresh(WID.mixed);
    const attempt = submitted(w);
    expect(attemptUnresolved({ ...w, legs: [] }, attempt, l => l.executable)).toBe(true);
    // missing one of two while the other moved on is still unresolved
    const oneGone = structuredClone(started(w));
    oneGone.legs = oneGone.legs!.slice(1);
    expect(attemptUnresolved(oneGone, attempt, l => l.executable)).toBe(true);
    // both present and moved on: settled
    expect(attemptUnresolved(started(w), attempt, l => l.executable)).toBe(false);
  });

  it('an old-format marker (no evidence fields) is read as unresolved, never as settled', () => {
    const w = fresh(WID.mixed);
    store.setItem(
      'withdrawal-approve-attempt:' + w.principal.id,
      JSON.stringify({ legs: [{ id: w.legs![0].id, status: 'Pending' }] }),
    );
    const a = readApproveAttempt(w.principal.id);
    expect(a?.legs).toEqual([]);
    expect(attemptUnresolved(started(w), a!, l => l.executable)).toBe(true);
  });
});
