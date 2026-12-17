import { beforeEach, describe, expect, it } from 'vitest';
import type { WithdrawalPrincipalRes } from '$lib/api/core/data-contracts';
import {
  ApprovalSafety,
  approvalStateFor,
  canApproveWithdrawal,
  confirmedApprovalResponse,
  parseWithdrawalPrincipal,
  pendingActionsAllowed,
  pendingNonPaymentActionsAllowed,
  type ApprovalStorage,
} from './approval';

const initial: WithdrawalPrincipalRes = {
  id: 'withdrawal-1',
  createAt: '2026-12-17T00:00:00Z',
  status: { status: 'Pending' },
  record: { amount: 100, method: 'PayNow', payNowNumber: '91234567' },
  complete: null,
  payout: null,
};
let pending: WithdrawalPrincipalRes;
let sequence = 0;
let storage: ApprovalStorage;
beforeEach(() => {
  pending = { ...initial, id: `withdrawal-${++sequence}` };
  const items = new Map<string, string>();
  storage = {
    getItem: key => items.get(key) ?? null,
    setItem: (key, value) => {
      items.set(key, value);
    },
    removeItem: key => {
      items.delete(key);
    },
  };
});

describe('approval recovery after errors or lost responses', () => {
  it('allows Pending card refunds to retain bookkeeping after pool rejection or requeue', async () => {
    const card: WithdrawalPrincipalRes = {
      ...pending,
      record: { ...pending.record, method: 'CardRefund', payNowNumber: null },
      payout: {
        fee: 4,
        reconcileAttempts: 0,
        attempt: 1,
        confirmationNumber: null,
        transferId: null,
        gatewayStatus: null,
        definitivelyFailed: false,
        postSettlementFailure: false,
      },
    };
    expect(canApproveWithdrawal(card)).toBe(true);
    expect(pendingActionsAllowed(card, 'ready')).toBe(true);
    expect(pendingNonPaymentActionsAllowed(card, 'ready')).toBe(true);
    expect(pendingActionsAllowed(card, 'unknown')).toBe(false);
    expect(pendingNonPaymentActionsAllowed(card, 'unknown')).toBe(false);

    const safety = new ApprovalSafety(card.id, storage);
    expect(safety.begin(card)).toBe(true);
    safety.fail();
    await safety.refresh(async () => card);
    expect(safety.state).toBe('ready');
    expect(safety.canSubmit(card)).toBe(true);
    expect(approvalStateFor(card.id, {}, storage)).toBe('ready');
  });

  it('hides PayNow payment and reserve-release actions for admins/customers without retirement proof', async () => {
    const payNow: WithdrawalPrincipalRes = {
      ...pending,
      payout: {
        fee: 4,
        reconcileAttempts: 0,
        attempt: 1,
        confirmationNumber: null,
        transferId: null,
        gatewayStatus: null,
        definitivelyFailed: false,
        postSettlementFailure: false,
      },
    };
    expect(canApproveWithdrawal(payNow)).toBe(false);
    expect(pendingActionsAllowed(payNow, 'ready')).toBe(false);
    expect(pendingNonPaymentActionsAllowed(payNow, 'ready')).toBe(false);
    expect(pendingNonPaymentActionsAllowed(payNow, 'unknown')).toBe(false);

    const safety = new ApprovalSafety(payNow.id, storage);
    await safety.refresh(async () => payNow);
    expect(safety.state).toBe('blocked');
    expect(pendingActionsAllowed(payNow, safety.state)).toBe(false);
    expect(pendingNonPaymentActionsAllowed(payNow, safety.state)).toBe(false);
    expect(pendingNonPaymentActionsAllowed(pending, 'ready')).toBe(true);
    expect(
      pendingNonPaymentActionsAllowed(
        { ...payNow, payout: { ...payNow.payout, gatewayStatus: 'REJECTED', definitivelyFailed: true } },
        'ready',
      ),
    ).toBe(true);
    expect(
      pendingNonPaymentActionsAllowed(
        { ...payNow, payout: { ...payNow.payout, postSettlementFailure: true } },
        'blocked',
      ),
    ).toBe(false);
  });

  it('persists unresolved attempts across a document reload until a full safe detail GET', async () => {
    const safety = new ApprovalSafety(pending.id, storage);
    safety.begin(pending);
    safety.fail();
    await safety.refresh(async () => {
      throw new Error('offline');
    });
    // A new document has no in-memory states, but the browser marker remains.
    const reloadedState = approvalStateFor(pending.id, {}, storage);
    expect(reloadedState).toBe('unknown');
    expect(pendingActionsAllowed(pending, reloadedState)).toBe(false);
    await safety.refresh(async () => ({ ...pending, status: { status: 'Processing' } }));
    expect(approvalStateFor(pending.id, {}, storage)).toBe('unknown');
    await safety.refresh(async () => pending);
    expect(approvalStateFor(pending.id, {}, storage)).toBe('ready');
  });

  it('keeps the persistent marker after an otherwise successful approve response', () => {
    const safety = new ApprovalSafety(pending.id, storage);
    safety.begin(pending);
    safety.finish();
    expect(approvalStateFor(pending.id, {}, storage)).toBe('unknown');
  });

  it('fails closed when browser storage is absent or any storage operation throws', async () => {
    expect(approvalStateFor(pending.id, {}, null)).toBe('unknown');
    const brokenRead = {
      ...storage,
      getItem: () => {
        throw new Error('blocked');
      },
    };
    expect(approvalStateFor(pending.id, {}, brokenRead)).toBe('unknown');
    const brokenWrite = {
      ...storage,
      setItem: () => {
        throw new Error('quota');
      },
    };
    const cannotPersist = new ApprovalSafety(pending.id, brokenWrite);
    expect(cannotPersist.begin(pending)).toBe(false);
    expect(cannotPersist.state).toBe('unknown');

    const freshId = { ...pending, id: 'remove-fails' };
    const cannotClear = new ApprovalSafety(freshId.id, {
      ...storage,
      removeItem: () => {
        throw new Error('blocked');
      },
    });
    expect(cannotClear.begin(freshId)).toBe(true);
    cannotClear.fail();
    expect(await cannotClear.refresh(async () => freshId)).toBeNull();
    expect(cannotClear.state).toBe('unknown');
    expect(approvalStateFor(freshId.id, {}, storage)).toBe('unknown');
  });

  it.each([
    { record: undefined },
    { payout: undefined },
    { complete: undefined },
    { payout: {} },
    { payout: { fee: 4, reconcileAttempts: 0 } },
  ])('never unlocks or publishes a partial recovery response %j', async partial => {
    const safety = new ApprovalSafety(pending.id, storage);
    safety.begin(pending);
    safety.fail();
    expect(await safety.refresh(async () => ({ ...pending, ...partial, id: pending.id }))).toBeNull();
    expect(safety.state).toBe('unknown');
    expect(approvalStateFor(pending.id, {}, storage)).toBe('unknown');
  });

  it('does not mistake only id and Pending status for proof that no payout exists', async () => {
    const safety = new ApprovalSafety(pending.id, storage);
    safety.begin(pending);
    safety.fail();
    expect(await safety.refresh(async () => ({ id: pending.id, status: { status: 'Pending' } }))).toBeNull();
    expect(safety.state).toBe('unknown');
    expect(approvalStateFor(pending.id, {}, storage)).toBe('unknown');
  });

  it('locks stale Pending through the entire reload, then permits a verified retry', async () => {
    const safety = new ApprovalSafety(pending.id, storage);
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
    const safety = new ApprovalSafety(pending.id, storage);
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
    const first = new ApprovalSafety(pending.id, storage);
    first.begin(pending);
    expect(pendingActionsAllowed(pending, first.state)).toBe(false);
    first.fail();
    await first.refresh(async () => {
      throw new Error('offline');
    });

    // Paging away/back or switching list/detail constructs another instance.
    const remounted = new ApprovalSafety(pending.id, storage);
    expect(remounted.state).toBe('unknown');
    expect(remounted.begin(pending)).toBe(false);
    expect(pendingActionsAllowed(pending, remounted.state)).toBe(false);

    const unrelated = { ...pending, id: 'unrelated-withdrawal' };
    expect(new ApprovalSafety(unrelated.id, storage).canSubmit(unrelated)).toBe(true);
    await remounted.refresh(async () => pending);
    expect(first.canSubmit(pending)).toBe(true);
    expect(pendingActionsAllowed(pending, first.state)).toBe(true);
  });

  it('shares an in-progress GET across remounts and never unlocks stale Pending for a live payout', async () => {
    const first = new ApprovalSafety(pending.id, storage);
    first.begin(pending);
    first.fail();
    let resolve!: (w: WithdrawalPrincipalRes) => void;
    const reload = first.refresh(
      () =>
        new Promise(r => {
          resolve = r;
        }),
    );
    const remounted = new ApprovalSafety(pending.id, storage);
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
      const safety = new ApprovalSafety(pending.id, storage);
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
    const safety = new ApprovalSafety(pending.id, storage);
    safety.begin(pending);
    safety.fail();
    const fresh = {
      ...pending,
      payout: {
        fee: 4,
        reconcileAttempts: 0,
        attempt: 1,
        gatewayStatus: 'REJECTED',
        definitivelyFailed: true,
        postSettlementFailure: false,
      },
    };
    await safety.refresh(async () => fresh);
    expect(safety.canSubmit(fresh)).toBe(true);
    expect(canApproveWithdrawal({ ...fresh, payout: { ...fresh.payout, postSettlementFailure: true } })).toBe(false);
  });

  it('never unlocks for another withdrawal or a completed approval', async () => {
    const safety = new ApprovalSafety(pending.id, storage);
    safety.begin(pending);
    safety.finish();
    expect(safety.canSubmit(pending)).toBe(false);
    await safety.refresh(async () => ({ ...pending, id: 'another-withdrawal' }));
    expect(safety.state).toBe('unknown');
    expect(safety.canSubmit(pending)).toBe(false);
  });
});

describe('approval response validation', () => {
  const p = { fee: 4, reconcileAttempts: 0, attempt: 1, definitivelyFailed: false, postSettlementFailure: false };

  it.each(['Pending', 'Processing', 'Completed', 'RequireManualIntervention'])(
    'rejects partial %s approve responses',
    status => {
      expect(confirmedApprovalResponse({ id: pending.id, status: { status } }, pending.id)).toBeNull();
      expect(confirmedApprovalResponse({ ...pending, status: { status }, payout: undefined }, pending.id)).toBeNull();
    },
  );

  it('requires complete principal and payout bookkeeping before acknowledging approval', () => {
    expect(parseWithdrawalPrincipal(pending)).toEqual(pending);
    expect(
      confirmedApprovalResponse({ ...pending, status: { status: 'Processing' }, payout: p }, pending.id),
    ).not.toBeNull();
    expect(confirmedApprovalResponse({ ...pending, status: { status: 'Processing' } }, pending.id)).toBeNull();
    expect(confirmedApprovalResponse({ ...pending, status: { status: 'Processing' }, payout: p }, 'other')).toBeNull();
    expect(
      parseWithdrawalPrincipal({ ...pending, payout: { ...p, definitivelyFailed: true, gatewayStatus: 'PROCESSING' } }),
    ).toBeNull();
  });
});
