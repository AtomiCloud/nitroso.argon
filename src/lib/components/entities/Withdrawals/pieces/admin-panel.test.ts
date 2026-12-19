import { describe, expect, it } from 'vitest';
import type { WithdrawalRes } from '$lib/api/core/data-contracts';
import { WID, WITHDRAWALS } from '$lib/api/pieces-mock/fixtures';
import { canCancelPieces, canRejectPieces, piecesApproveAvailability } from './legs';
import { adminActionPlan, approvePayAmount, initials, legTone, statusTone, withdrawalTotals } from './admin-panel';

const mixed = (): WithdrawalRes => WITHDRAWALS[WID.mixed]();
const processing = (): WithdrawalRes => {
  const w = WITHDRAWALS[WID.payNowOnly]();
  w.principal.status = { status: 'Processing' } as never;
  for (const l of w.legs!) if (!l.absorbedByFee) l.status = 'Processing';
  return w;
};
const completed = (): WithdrawalRes => WITHDRAWALS[WID.completed]();
const OWNER_ID = 'cccccccc-0000-4000-8000-000000000001';

describe('adminActionPlan: the lead action comes from the existing gates', () => {
  it('a Pending withdrawal that may be paid leads with Approve; Reject is secondary; Cancel only for its own user', () => {
    const w = mixed();
    const plan = adminActionPlan(w, 'ready', null);
    expect(piecesApproveAvailability(w, 'ready').allowed).toBe(true);
    expect(plan).toMatchObject({ showApprove: true, primary: 'approve', showReject: true, showCancel: false });
    // zinc cancels for the caller only: the admin who is not the owner never gets it
    expect(adminActionPlan(w, 'ready', 'someone-else').showCancel).toBe(false);
    expect(adminActionPlan(w, 'ready', OWNER_ID).showCancel).toBe(canCancelPieces(w, OWNER_ID));
    expect(adminActionPlan(w, 'ready', OWNER_ID).showCancel).toBe(true);
  });

  it('Reject / Cancel appear exactly when canRejectPieces / canCancelPieces say so', () => {
    for (const make of [
      mixed,
      processing,
      completed,
      () => WITHDRAWALS[WID.cardFailed](),
      () => WITHDRAWALS[WID.failover](),
    ]) {
      const w = make();
      const plan = adminActionPlan(w, 'ready', OWNER_ID);
      expect(plan.showReject).toBe(canRejectPieces(w));
      expect(plan.showCancel).toBe(canCancelPieces(w, OWNER_ID));
    }
  });

  it('while money is moving and Approve is closed, the in-flight note leads and Approve stays below, disabled', () => {
    const w = processing();
    const plan = adminActionPlan(w, 'ready', null);
    expect(piecesApproveAvailability(w, 'ready').allowed).toBe(false);
    expect(plan.showApprove).toBe(true);
    expect(plan.primary).toBe('sending');
    expect(plan.showLiveNotice).toBe(true);
    expect(plan.showReject).toBe(false);
  });

  it('no second note while Approve draws its own (the lock waits for a read)', () => {
    for (const state of ['unknown', 'refreshing'] as const) {
      const plan = adminActionPlan(processing(), state, null);
      expect(plan.showLiveNotice).toBe(false);
      expect(plan.primary).toBe('sending');
    }
  });

  it('a locked Approve on a Pending withdrawal still leads (it is shown disabled with its reason)', () => {
    const plan = adminActionPlan(mixed(), 'unknown', null);
    expect(plan.primary).toBe('approve');
    expect(plan.showLiveNotice).toBe(false);
  });

  it('a finished withdrawal has nothing to lead with', () => {
    const plan = adminActionPlan(completed(), 'complete', null);
    expect(plan).toMatchObject({ showApprove: false, primary: 'none', showLiveNotice: false, showReject: false });
  });

  it('a parked withdrawal shows Approve (Pay remaining) only through the same status rule as before', () => {
    const w = WITHDRAWALS[WID.cardFailed]();
    expect(w.principal.status.status).toBe('RequireManualIntervention');
    expect(adminActionPlan(w, 'ready', null).showApprove).toBe(true);
  });
});

describe('approvePayAmount', () => {
  it('is the net of the legs an Approve press would pay (what the dialog lists)', () => {
    expect(approvePayAmount(mixed())).toBe(44.85);
  });
  it('is null when there is nothing executable to pay', () => {
    const sent = processing();
    for (const l of sent.legs!) l.executable = false;
    expect(approvePayAmount(sent)).toBeNull();
    expect(approvePayAmount(completed())).toBeNull();
  });
  it('ignores an absorbed leg', () => {
    const w = mixed();
    w.legs![0] = { ...w.legs![0], absorbedByFee: true, net: 0, status: 'Skipped', executable: false };
    expect(approvePayAmount(w)).toBe(24.85);
  });
});

describe('withdrawalTotals', () => {
  it('requested, fee and what the user receives come from the legs', () => {
    expect(withdrawalTotals(mixed())).toEqual({ requested: 46, fee: 1.15, receives: 44.85 });
  });
  it('shows nothing when the legs do not add up to the requested amount', () => {
    const w = mixed();
    w.principal.record.amount = 50;
    expect(withdrawalTotals(w)).toBeNull();
  });
  it('shows nothing without legs', () => {
    const w = mixed();
    w.legs = [];
    expect(withdrawalTotals(w)).toBeNull();
  });
});

describe('tones and initials', () => {
  it('maps withdrawal and leg statuses to chip colours', () => {
    expect(statusTone('Pending')).toBe('warn');
    expect(statusTone('Processing')).toBe('info');
    expect(statusTone('Completed')).toBe('ok');
    expect(statusTone('RequireManualIntervention')).toBe('bad');
    expect(statusTone('Cancel')).toBe('mut');
    expect(statusTone(undefined)).toBe('mut');
    expect(legTone('Processing')).toBe('info');
    expect(legTone('Completed')).toBe('ok');
    expect(legTone('Failed')).toBe('bad');
    expect(legTone('ReturnedToWallet')).toBe('warn');
    expect(legTone('Pending')).toBe('mut');
  });
  it('initials', () => {
    expect(initials('alex tan')).toBe('AT');
    expect(initials('sample.user')).toBe('SU');
    expect(initials('alex')).toBe('AL');
    expect(initials('')).toBe('?');
    expect(initials(null)).toBe('?');
  });
});
