import type { WithdrawalPrincipalRes, WithdrawalRes } from '$lib/api/core/data-contracts';
import { get } from 'svelte/store';
import {
  ApprovalSafety,
  approvalStateFor,
  approvalStates,
  isPiecesFlow,
  parseWithdrawalPrincipal,
  type ApprovalState,
  type ApprovalStorage,
} from './approval';
import { payoutStage } from './payout';
import { legPayoutStage, legsOf, parsePiecesWithdrawal, piecesApprovalPolicy } from './pieces/legs';

/**
 * Pure predicates for the live status of a withdrawal and the wording of the approval notice.
 * None of this grants permission to do anything: the Approve lock (ApprovalSafety) is judged
 * elsewhere and is not loosened by what is "in flight" here.
 */

const TERMINAL = new Set(['Completed', 'Cancel', 'Rejected']);

/**
 * Legacy / list row (a principal alone): in flight exactly while the withdrawal is Processing, i.e. the
 * PayNow transfer is being created or sent, or the card refunds are not all settled yet. Pending (nothing
 * sent), RequireManualIntervention (parked for a person) and Completed / Cancel / Rejected are not polled.
 */
export function principalInFlight(w: Pick<WithdrawalPrincipalRes, 'status'> | null | undefined): boolean {
  return w?.status?.status === 'Processing';
}

/**
 * Pieces detail: in flight while the withdrawal is Processing, or any live leg is Processing
 * (a PayNow leg being sent / dispatched, a card leg whose refund is not settled). A parked withdrawal
 * with a Processing leg is still moving money, so it is polled too. A terminal withdrawal never is.
 */
export function piecesInFlight(w: Pick<WithdrawalRes, 'principal' | 'legs'> | null | undefined): boolean {
  if (!w?.principal) return false;
  const status = w.principal.status?.status ?? '';
  if (TERMINAL.has(status)) return false;
  if (status === 'Processing') return true;
  return legsOf(w).some(l => l.status === 'Processing' && !l.absorbedByFee);
}

/** The detail page: legacy or Pieces. */
export function withdrawalInFlight(w: Pick<WithdrawalRes, 'principal' | 'legs'> | null | undefined): boolean {
  if (!w?.principal) return false;
  return isPiecesFlow(w.principal) ? piecesInFlight(w) : principalInFlight(w.principal);
}

/**
 * Does the DATA itself say the outcome is unclear (rather than merely "still sending")? True for a parked
 * (RequireManualIntervention) withdrawal, a payout stage of "unknown", or a post-settlement failure. A parked
 * withdrawal that is not at all in flight is also ambiguous for the notice, but polling already stops there.
 */
export function withdrawalAmbiguous(w: Pick<WithdrawalRes, 'principal' | 'legs'> | null | undefined): boolean {
  if (!w?.principal) return false;
  const p = w.principal;
  if (p.status?.status === 'RequireManualIntervention') return true;
  if (isPiecesFlow(p)) {
    return legsOf(w).some(
      l =>
        l.postSettlementFailure === true || l.payout?.postSettlementFailure === true || legPayoutStage(l) === 'unknown',
    );
  }
  return p.payout?.postSettlementFailure === true || payoutStage(p) === 'unknown';
}

export type NoticeTone = 'calm' | 'danger';

export interface ApprovalNotice {
  i18nKey: 'withdrawals.approve.sendingToBank' | 'withdrawals.approve.statusUnknown';
  tone: NoticeTone;
}

export const SENDING_NOTICE: ApprovalNotice = { i18nKey: 'withdrawals.approve.sendingToBank', tone: 'calm' };
export const UNKNOWN_NOTICE: ApprovalNotice = { i18nKey: 'withdrawals.approve.statusUnknown', tone: 'danger' };

export interface ApprovalNoticeInput {
  /** the Approve lock state (unchanged semantics) */
  state: ApprovalState;
  /** the latest data says money is moving normally (see {@link withdrawalInFlight}) */
  inFlight: boolean;
  /** the latest data itself is ambiguous (see {@link withdrawalAmbiguous}) */
  ambiguous: boolean;
  /** our own approve call failed / timed out / threw and has not been read back since: we do not know if money moved */
  localFailure?: boolean;
  /** zinc ACCEPTED our approve call (2xx) and we are reading the result back */
  accepted?: boolean;
  /**
   * Legacy only: does the data prove another payment is safe (canApproveWithdrawal)? A lock that is already
   * "ready" but whose data does NOT prove it is still a locked Approve, so it still needs a word. Default true.
   */
  canApprove?: boolean;
}

/**
 * Which note sits under a locked Approve, or null when there is nothing to say.
 *
 * - submitting, or ready with data that proves Approve is safe: nothing (the button itself shows the progress).
 *   Ready but NOT provably safe (`canApprove === false`) is a locked Approve like any other.
 * - calm "Sending to the bank… updates automatically": a NORMAL in-flight payout, i.e. zinc's data shows it
 *   moving and nothing is ambiguous, or zinc just accepted our approve and we are reading it back.
 * - red "Status unknown": everything else, in particular ambiguous data, a local failure whose outcome we have
 *   not read, and a lock with no evidence either way.
 *
 * It only chooses words and colour: the lock itself stays exactly as ApprovalSafety left it.
 */
export function approvalNotice(i: ApprovalNoticeInput): ApprovalNotice | null {
  if (i.state === 'submitting') return null;
  if (i.state === 'ready' && i.canApprove !== false) return null;
  if (i.ambiguous || i.localFailure) return UNKNOWN_NOTICE;
  if (i.inFlight) return SENDING_NOTICE;
  if (i.accepted && (i.state === 'unknown' || i.state === 'refreshing')) return SENDING_NOTICE;
  return UNKNOWN_NOTICE;
}

/** Accept a fetched withdrawal only if it is a valid payload for this id (never apply a partial / foreign one). */
export function validFreshWithdrawal(value: unknown, id: string): WithdrawalRes | null {
  if (typeof value !== 'object' || value === null) return null;
  const w = value as WithdrawalRes;
  if (!w.principal || w.principal.id !== id) return null;
  if (isPiecesFlow(w.principal)) {
    const parsed = parsePiecesWithdrawal(w);
    return parsed && parsed.principal.id === id ? parsed : null;
  }
  return parseWithdrawalPrincipal(w.principal) ? w : null;
}

/** Same, for a list row. */
export function validFreshPrincipal(value: unknown, id: string): WithdrawalPrincipalRes | null {
  const p = parseWithdrawalPrincipal(value);
  return p && p.id === id ? p : null;
}

/**
 * A counter of user actions (approve, reject, cancel, refresh, …). A poll remembers the value when it starts and
 * throws its answer away if it changed: an action that ran while the read was out makes that read stale.
 */
let actionEpochValue = 0;
export const actionEpoch = (): number => actionEpochValue;
export const noteAction = (): void => {
  actionEpochValue++;
};

/**
 * A poll just applied a fresh, validated read. If the Approve lock is waiting on exactly such a read
 * (unknown / blocked / complete; never while submitting or refreshing), judge it the same way the manual
 * "Refresh now" does: the existing policy, nothing looser. It releases the lock only if that policy says
 * this read proves another payment is safe, and otherwise leaves it locked (blocked / unknown).
 */
export function rejudgeLockFromPoll(fresh: WithdrawalRes, storage?: ApprovalStorage | null): void {
  const id = fresh.principal.id;
  const state = approvalStateFor(id, get(approvalStates), storage);
  if (state !== 'unknown' && state !== 'blocked' && state !== 'complete') return;
  if (isPiecesFlow(fresh.principal)) {
    void new ApprovalSafety<WithdrawalRes>(id, storage, piecesApprovalPolicy).refresh(async () => fresh);
  } else {
    void new ApprovalSafety<WithdrawalPrincipalRes>(id, storage).refresh(async () => fresh.principal);
  }
}
