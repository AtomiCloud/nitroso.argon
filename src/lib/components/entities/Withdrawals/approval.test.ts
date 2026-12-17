import { beforeEach, describe, expect, it } from 'vitest';
import type { WithdrawalPrincipalRes } from '$lib/api/core/data-contracts';
import { ApprovalSafety, canApproveWithdrawal, pendingActionsAllowed } from './approval';

const initial: WithdrawalPrincipalRes = {
  id: 'withdrawal-1',
  createAt: '',
  status: { status: 'Pending' },
  record: { amount: 100, method: 'PayNow', payNowNumber: '91234567' },
  complete: null,
  payout: null,
};
let pending: WithdrawalPrincipalRes;
let sequence = 0;
beforeEach(() => {
  pending = { ...initial, id: `withdrawal-${++sequence}` };
});

describe('approval recovery after errors or lost responses', () => {
  it('locks stale Pending through the entire reload, then permits a verified retry', async () => {
    const safety = new ApprovalSafety(pending.id);
    expect(safety.begin(pending)).toBe(true);
    expect(safety.begin(pending)).toBe(false);
    safety.fail();
    expect(safety.canSubmit(pending)).toBe(false);
    let resolve!: (w: WithdrawalPrincipalRes) => void;
    const reload = safety.refresh(
      () =>
        new Promise(r => {
          resolve = r;
        }),
    );
    expect(safety.state).toBe('refreshing');
    expect(safety.begin(pending)).toBe(false);
    resolve(pending);
    await reload;
    expect(safety.canSubmit(pending)).toBe(true);
  });

  it('keeps approval locked when reload fails, until a subsequent successful reload', async () => {
    const safety = new ApprovalSafety(pending.id);
    safety.begin(pending);
    safety.fail();
    expect(
      await safety.refresh(async () => {
        throw new Error('offline');
      }),
    ).toBeNull();
    expect(safety.state).toBe('unknown');
    expect(safety.begin(pending)).toBe(false);
    await safety.refresh(async () => pending);
    expect(safety.begin(pending)).toBe(true);
  });

  it('preserves the lock and hides manual payment/rejection when a cached row remounts', async () => {
    const first = new ApprovalSafety(pending.id);
    first.begin(pending);
    expect(pendingActionsAllowed(pending, first.state)).toBe(false);
    first.fail();
    await first.refresh(async () => {
      throw new Error('offline');
    });

    // Paging away/back or switching list/detail constructs another instance.
    const remounted = new ApprovalSafety(pending.id);
    expect(remounted.state).toBe('unknown');
    expect(remounted.begin(pending)).toBe(false);
    expect(pendingActionsAllowed(pending, remounted.state)).toBe(false);

    const unrelated = { ...pending, id: 'unrelated-withdrawal' };
    expect(new ApprovalSafety(unrelated.id).canSubmit(unrelated)).toBe(true);
    await remounted.refresh(async () => pending);
    expect(first.canSubmit(pending)).toBe(true);
    expect(pendingActionsAllowed(pending, first.state)).toBe(true);
  });

  it('shares an in-progress GET across remounts and never unlocks stale Pending for a live payout', async () => {
    const first = new ApprovalSafety(pending.id);
    first.begin(pending);
    first.fail();
    let resolve!: (w: WithdrawalPrincipalRes) => void;
    const reload = first.refresh(
      () =>
        new Promise(r => {
          resolve = r;
        }),
    );
    const remounted = new ApprovalSafety(pending.id);
    expect(remounted.state).toBe('refreshing');
    expect(remounted.begin(pending)).toBe(false);
    expect(pendingActionsAllowed(pending, remounted.state)).toBe(false);
    let duplicateGet = false;
    await remounted.refresh(async () => {
      duplicateGet = true;
      return pending;
    });
    expect(duplicateGet).toBe(false);
    resolve({ ...pending, status: { status: 'Processing' } });
    await reload;
    expect(remounted.state).toBe('blocked');
    expect(pendingActionsAllowed(pending, remounted.state)).toBe(false);
  });

  it.each(['Processing', 'Completed', 'RequireManualIntervention'])(
    'blocks a fresh %s after an accepted request loses its response',
    async status => {
      const safety = new ApprovalSafety(pending.id);
      safety.begin(pending);
      safety.fail();
      await safety.refresh(async () => ({ ...pending, status: { status } }));
      expect(safety.state).toBe('blocked');
      expect(safety.canSubmit(pending)).toBe(false);
    },
  );

  it.each([
    { attempt: 1 },
    { transferId: 't' },
    { confirmationNumber: 't' },
    { gatewayStatus: 'PROCESSING' },
    { gatewayStatus: 'REJECTED' },
    {},
  ])('refuses Pending with unretired payout evidence %j', payout => {
    expect(canApproveWithdrawal({ ...pending, payout: { fee: 4, reconcileAttempts: 0, ...payout } })).toBe(false);
  });

  it('permits a fresh Pending after a definitive first-send rejection only', async () => {
    const safety = new ApprovalSafety(pending.id);
    safety.begin(pending);
    safety.fail();
    const fresh = {
      ...pending,
      payout: { fee: 4, reconcileAttempts: 0, attempt: 1, gatewayStatus: 'REJECTED', definitivelyFailed: true },
    };
    await safety.refresh(async () => fresh);
    expect(safety.canSubmit(fresh)).toBe(true);
    expect(canApproveWithdrawal({ ...fresh, payout: { ...fresh.payout, postSettlementFailure: true } })).toBe(false);
  });

  it('never unlocks for another withdrawal or a completed approval', async () => {
    const safety = new ApprovalSafety(pending.id);
    safety.begin(pending);
    safety.finish();
    expect(safety.canSubmit(pending)).toBe(false);
    await safety.refresh(async () => ({ ...pending, id: 'another-withdrawal' }));
    expect(safety.state).toBe('unknown');
    expect(safety.canSubmit(pending)).toBe(false);
  });
});
