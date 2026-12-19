import { describe, expect, it } from 'vitest';
import type { WithdrawalPrincipalRes, WithdrawalRes } from '$lib/api/core/data-contracts';
import { WID, WITHDRAWALS } from '$lib/api/pieces-mock/fixtures';
import type { ApprovalState } from './approval';
import {
  SENDING_NOTICE,
  UNKNOWN_NOTICE,
  approvalNotice,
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
