import { describe, expect, it } from 'vitest';
import type { WithdrawalPrincipalRes, WithdrawalRes } from '$lib/api/core/data-contracts';
import { WID, WITHDRAWALS } from '$lib/api/pieces-mock/fixtures';
import { get } from 'svelte/store';
import {
  ApprovalSafety,
  approvalStateFor,
  approvalStates,
  canApproveWithdrawal,
  type ApprovalState,
  type ApprovalStorage,
} from './approval';
import { piecesApprovalPolicy } from './pieces/legs';
import {
  SENDING_NOTICE,
  UNKNOWN_NOTICE,
  actionEpoch,
  approvalNotice,
  noteAction,
  rejudgeLockFromPoll,
  piecesInFlight,
  principalInFlight,
  validFreshPrincipal,
  validFreshWithdrawal,
  withdrawalAmbiguous,
  withdrawalInFlight,
} from './live-status';

const principal = (status: string, over: Record<string, unknown> = {}): WithdrawalPrincipalRes =>
  ({
    id: 'w-1',
    createAt: '2024-01-01T00:00:00Z',
    status: { status },
    record: { amount: 10, method: 'PayNow', payNowNumber: '91234567' },
    payout: null,
    complete: null,
    ...over,
  }) as unknown as WithdrawalPrincipalRes;
const legacy = (status: string, over: Record<string, unknown> = {}): WithdrawalRes =>
  ({ principal: principal(status, over), legs: [] }) as unknown as WithdrawalRes;
const pieces = (id: string) => WITHDRAWALS[id]();
const withLegStatus = (w: WithdrawalRes, status: string, nth = 0): WithdrawalRes => {
  const c = structuredClone(w);
  c.legs![nth].status = status as never;
  return c;
};

describe('in flight (legacy / list rows)', () => {
  it.each([
    ['Processing', true],
    ['Pending', false],
    ['Completed', false],
    ['Cancel', false],
    ['Rejected', false],
    ['RequireManualIntervention', false],
  ])('%s → %s', (status, expected) => {
    expect(principalInFlight(principal(status))).toBe(expected);
    expect(withdrawalInFlight(legacy(status))).toBe(expected);
  });

  it('is false for nothing', () => {
    expect(principalInFlight(null)).toBe(false);
    expect(withdrawalInFlight(null)).toBe(false);
  });
});

describe('in flight (Pieces detail)', () => {
  it('a Processing withdrawal is in flight', () => {
    const w = structuredClone(pieces(WID.mixed));
    w.principal.status.status = 'Processing';
    expect(piecesInFlight(w)).toBe(true);
    expect(withdrawalInFlight(w)).toBe(true);
  });

  it('a leg that is sending / dispatching is in flight even if the withdrawal is still Pending or parked', () => {
    for (const status of ['Pending', 'RequireManualIntervention']) {
      const w = withLegStatus(pieces(WID.mixed), 'Processing');
      w.principal.status.status = status;
      expect(piecesInFlight(w)).toBe(true);
    }
  });

  it('nothing in flight: Pending with untouched legs, or a parked one', () => {
    expect(piecesInFlight(pieces(WID.mixed))).toBe(false);
    const parked = structuredClone(pieces(WID.mixed));
    parked.principal.status.status = 'RequireManualIntervention';
    expect(piecesInFlight(parked)).toBe(false);
  });

  it.each(['Completed', 'Cancel', 'Rejected'])('%s is terminal even if a leg still says Processing', status => {
    const w = withLegStatus(pieces(WID.mixed), 'Processing');
    w.principal.status.status = status;
    expect(piecesInFlight(w)).toBe(false);
  });

  it('a completed fixture is not in flight', () => {
    expect(withdrawalInFlight(pieces(WID.completed))).toBe(false);
  });
});

describe('ambiguous data', () => {
  it('a parked (RequireManualIntervention) legacy withdrawal is ambiguous', () => {
    expect(withdrawalAmbiguous(legacy('RequireManualIntervention'))).toBe(true);
  });
  it('a normal Processing legacy withdrawal is not', () => {
    expect(withdrawalAmbiguous(legacy('Processing'))).toBe(false);
  });
  it('a post-settlement failure is ambiguous', () => {
    const w = legacy('Processing', { payout: { postSettlementFailure: true } });
    expect(withdrawalAmbiguous(w)).toBe(true);
  });
  it('a parked Pieces withdrawal is ambiguous; a Processing one is not', () => {
    const parked = structuredClone(pieces(WID.mixed));
    parked.principal.status.status = 'RequireManualIntervention';
    expect(withdrawalAmbiguous(parked)).toBe(true);
    const processing = withLegStatus(pieces(WID.mixed), 'Processing');
    processing.principal.status.status = 'Processing';
    expect(withdrawalAmbiguous(processing)).toBe(false);
  });
});

describe('approvalNotice: calm "sending" vs red "status unknown"', () => {
  const base = { inFlight: false, ambiguous: false };
  const locked: ApprovalState[] = ['unknown', 'blocked', 'refreshing', 'complete'];

  it('says nothing when Approve is open or being pressed', () => {
    expect(approvalNotice({ ...base, state: 'ready' })).toBeNull();
    expect(approvalNotice({ ...base, state: 'submitting' })).toBeNull();
    expect(approvalNotice({ state: 'ready', inFlight: true, ambiguous: true })).toBeNull();
  });

  it.each(locked)('a normal in-flight payout is calm in state %s (the lock itself is unchanged)', state => {
    const n = approvalNotice({ ...base, state, inFlight: true });
    expect(n).toEqual(SENDING_NOTICE);
    expect(n?.tone).toBe('calm');
    expect(n?.i18nKey).toBe('withdrawals.approve.sendingToBank');
  });

  it.each(locked)('ambiguous data is red in state %s even if it is also "in flight"', state => {
    expect(approvalNotice({ state, inFlight: true, ambiguous: true })).toEqual(UNKNOWN_NOTICE);
    expect(approvalNotice({ state, inFlight: false, ambiguous: true })).toEqual(UNKNOWN_NOTICE);
  });

  it.each(locked)(
    'a local approve failure not read back is red in state %s, even if the data looks in flight',
    state => {
      expect(approvalNotice({ state, inFlight: true, ambiguous: false, localFailure: true })).toEqual(UNKNOWN_NOTICE);
      expect(approvalNotice({ state, inFlight: false, ambiguous: false, localFailure: true })).toEqual(UNKNOWN_NOTICE);
    },
  );

  it.each(locked)('a lock with no evidence either way is red in state %s', state => {
    const n = approvalNotice({ ...base, state });
    expect(n).toEqual(UNKNOWN_NOTICE);
    expect(n?.tone).toBe('danger');
    expect(n?.i18nKey).toBe('withdrawals.approve.statusUnknown');
  });

  it('zinc accepted the approve and we are reading it back: calm only while unknown / refreshing', () => {
    expect(approvalNotice({ ...base, state: 'unknown', accepted: true })).toEqual(SENDING_NOTICE);
    expect(approvalNotice({ ...base, state: 'refreshing', accepted: true })).toEqual(SENDING_NOTICE);
    // a read-back that settled on "blocked" with nothing in flight is not covered by the acceptance
    expect(approvalNotice({ ...base, state: 'blocked', accepted: true })).toEqual(UNKNOWN_NOTICE);
  });

  it('an accepted approve is still red if its own data is ambiguous or a local failure is pending', () => {
    expect(approvalNotice({ state: 'refreshing', inFlight: false, ambiguous: true, accepted: true })).toEqual(
      UNKNOWN_NOTICE,
    );
    expect(
      approvalNotice({ state: 'refreshing', inFlight: false, ambiguous: false, accepted: true, localFailure: true }),
    ).toEqual(UNKNOWN_NOTICE);
  });

  it('end to end: Pieces Processing is calm, a parked one is red, a terminal one has nothing to poll', () => {
    const processing = withLegStatus(pieces(WID.mixed), 'Processing');
    processing.principal.status.status = 'Processing';
    const parked = structuredClone(pieces(WID.mixed));
    parked.principal.status.status = 'RequireManualIntervention';
    const done = pieces(WID.completed);
    const of = (w: WithdrawalRes) =>
      approvalNotice({ state: 'unknown', inFlight: withdrawalInFlight(w), ambiguous: withdrawalAmbiguous(w) });
    expect(of(processing)).toEqual(SENDING_NOTICE);
    expect(of(parked)).toEqual(UNKNOWN_NOTICE);
    expect(withdrawalInFlight(done)).toBe(false);
  });
});

describe('fresh payload validation', () => {
  it('accepts only a valid payload for the same id', () => {
    const w = pieces(WID.mixed);
    expect(validFreshWithdrawal(w, w.principal.id)).not.toBeNull();
    expect(validFreshWithdrawal(w, 'someone-else')).toBeNull();
    expect(validFreshWithdrawal(null, 'x')).toBeNull();
    expect(validFreshWithdrawal({ principal: { id: 'x' } }, 'x')).toBeNull();
  });
  it('rejects a partial row', () => {
    expect(validFreshPrincipal({ id: 'w-1' }, 'w-1')).toBeNull();
    expect(validFreshPrincipal(undefined, 'w-1')).toBeNull();
  });
});

describe('approvalNotice: a "ready" lock whose data does not prove Approve is safe (legacy)', () => {
  const base = { state: 'ready' as const, inFlight: false, ambiguous: false };

  it('stays silent only while the data proves it safe (or canApprove is not given)', () => {
    expect(approvalNotice(base)).toBeNull();
    expect(approvalNotice({ ...base, canApprove: true })).toBeNull();
  });

  it('is red (with its Refresh link) when ready but not provably safe: it must never be a silent disabled Approve', () => {
    expect(approvalNotice({ ...base, canApprove: false })).toEqual(UNKNOWN_NOTICE);
    expect(approvalNotice({ ...base, canApprove: false, ambiguous: true })).toEqual(UNKNOWN_NOTICE);
  });

  it('is calm when that data genuinely shows a normal in-flight payout', () => {
    expect(approvalNotice({ ...base, canApprove: false, inFlight: true })).toEqual(SENDING_NOTICE);
  });

  it('a real Pending row with a payout that is not definitively failed is "ready but not safe"', () => {
    const row = legacy('Pending', {
      payout: {
        fee: 0,
        reconcileAttempts: 0,
        attempt: 1,
        definitivelyFailed: false,
        postSettlementFailure: false,
        gatewayStatus: 'PROCESSING',
      },
    });
    expect(canApproveWithdrawal(row.principal)).toBe(false);
    expect(
      approvalNotice({
        state: 'ready',
        inFlight: withdrawalInFlight(row),
        ambiguous: withdrawalAmbiguous(row),
        canApprove: canApproveWithdrawal(row.principal),
      }),
    ).toEqual(UNKNOWN_NOTICE);
  });

  it('submitting is still silent', () => {
    expect(approvalNotice({ ...base, state: 'submitting', canApprove: false })).toBeNull();
  });
});

describe('rejudgeLockFromPoll: a poll feeds a fresh read through the EXISTING policy', () => {
  const memory = (): ApprovalStorage => {
    const d = new Map<string, string>();
    return { getItem: k => d.get(k) ?? null, setItem: (k, v) => void d.set(k, v), removeItem: k => void d.delete(k) };
  };
  let seq = 0;
  const unique = (w: WithdrawalRes): WithdrawalRes => {
    const c = structuredClone(w);
    c.principal.id = `${w.principal.id}-rejudge-${++seq}`;
    return c;
  };
  // every live leg is being sent: nothing is left to pay, so the policy must keep Approve closed
  const allLegsSending = (): WithdrawalRes => {
    const w = unique(pieces(WID.mixed));
    w.principal.status.status = 'Processing';
    for (const l of w.legs!) if (!l.absorbedByFee) l.status = 'Processing';
    return w;
  };
  const lock = (storage: ApprovalStorage, id: string) => storage.setItem(`withdrawal-approval-unresolved:${id}`, '1');
  const stateOf = (id: string, storage: ApprovalStorage) => approvalStateFor(id, get(approvalStates), storage);
  const settle = () => new Promise(r => setTimeout(r, 0));

  it('Pieces: releases an unknown lock only when the fresh read passes the pieces policy', async () => {
    const storage = memory();
    const safe = unique(pieces(WID.mixed));
    lock(storage, safe.principal.id);
    expect(stateOf(safe.principal.id, storage)).toBe('unknown');
    rejudgeLockFromPoll(safe, storage);
    await settle();
    expect(stateOf(safe.principal.id, storage)).toBe('ready');
  });

  it('Pieces: a read that still shows a leg in flight keeps it locked (blocked)', async () => {
    const storage = memory();
    const busy = allLegsSending();
    lock(storage, busy.principal.id);
    rejudgeLockFromPoll(busy, storage);
    await settle();
    expect(stateOf(busy.principal.id, storage)).toBe('blocked');
  });

  it('Pieces: an unverified read never releases it', async () => {
    const storage = memory();
    const unverified = unique(pieces(WID.unverified));
    lock(storage, unverified.principal.id);
    rejudgeLockFromPoll(unverified, storage);
    await settle();
    expect(stateOf(unverified.principal.id, storage)).not.toBe('ready');
  });

  it('Pieces: a blocked lock is released once the read is safe, and not before', async () => {
    const storage = memory();
    const busy = allLegsSending();
    lock(storage, busy.principal.id);
    rejudgeLockFromPoll(busy, storage);
    await settle();
    expect(stateOf(busy.principal.id, storage)).toBe('blocked');
    const back = structuredClone(pieces(WID.mixed));
    back.principal.id = busy.principal.id;
    rejudgeLockFromPoll(back, storage);
    await settle();
    expect(stateOf(back.principal.id, storage)).toBe('ready');
  });

  it('never touches a lock that is submitting or refreshing, or one that is already ready', async () => {
    const storage = memory();
    const w = unique(pieces(WID.mixed));
    const safety = new ApprovalSafety<WithdrawalRes>(w.principal.id, storage, piecesApprovalPolicy);
    expect(safety.begin(w)).toBe(true);
    expect(stateOf(w.principal.id, storage)).toBe('submitting');
    rejudgeLockFromPoll(w, storage);
    await settle();
    expect(stateOf(w.principal.id, storage)).toBe('submitting');

    const ready = unique(pieces(WID.mixed));
    const unsafe = structuredClone(ready);
    unsafe.principal.status.status = 'Processing';
    rejudgeLockFromPoll(unsafe, storage);
    await settle();
    expect(stateOf(ready.principal.id, storage)).toBe('ready');
  });

  it('legacy: releases only when the fresh row proves the payout is retired', async () => {
    const storage = memory();
    const id = 'legacy-rejudge-1';
    lock(storage, id);
    const live = legacy('Pending', {
      id,
      payout: { fee: 0, reconcileAttempts: 0, attempt: 1, definitivelyFailed: false, postSettlementFailure: false },
    });
    rejudgeLockFromPoll(live, storage);
    await settle();
    expect(stateOf(id, storage)).toBe('blocked');
    const failed = legacy('Pending', {
      id,
      payout: {
        fee: 0,
        reconcileAttempts: 0,
        attempt: 1,
        definitivelyFailed: true,
        postSettlementFailure: false,
        gatewayStatus: 'FAILED',
      },
    });
    rejudgeLockFromPoll(failed, storage);
    await settle();
    expect(stateOf(id, storage)).toBe('ready');
    // and a post-settlement failure never releases it
    const id2 = 'legacy-rejudge-2';
    lock(storage, id2);
    rejudgeLockFromPoll(
      legacy('Pending', {
        id: id2,
        payout: { fee: 0, reconcileAttempts: 0, attempt: 1, definitivelyFailed: false, postSettlementFailure: true },
      }),
      storage,
    );
    await settle();
    expect(stateOf(id2, storage)).not.toBe('ready');
  });
});

describe('actionEpoch', () => {
  it('moves on every noted action, so a poll started before it can be recognised as stale', () => {
    const before = actionEpoch();
    noteAction();
    expect(actionEpoch()).toBe(before + 1);
  });
});
