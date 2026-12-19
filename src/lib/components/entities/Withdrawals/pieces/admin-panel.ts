// Pure helpers for the admin view of ONE Pieces withdrawal (AdminWithdrawal.svelte). Nothing here grants any
// permission: every "may the admin do X" answer comes from the EXISTING gates (piecesApproveAvailability,
// canRejectPieces, canCancelPieces, withdrawalInFlight). This file only decides which of the allowed things the
// screen leads with, and how the status words are coloured.
import type { WithdrawalLegRes, WithdrawalRes } from '$lib/api/core/data-contracts';
import type { ApprovalState } from '../approval';
import { withdrawalInFlight } from '../live-status';
import { canCancelPieces, canRejectPieces, executableLegs, legsOf, piecesApproveAvailability } from './legs';

export type Tone = 'ok' | 'info' | 'warn' | 'bad' | 'mut';

/** Chip colour of a withdrawal status (the words stay the existing withdrawals.status.* ones). */
export function statusTone(status: string | null | undefined): Tone {
  switch (status) {
    case 'Completed':
      return 'ok';
    case 'Processing':
      return 'info';
    case 'Pending':
      return 'warn';
    case 'RequireManualIntervention':
    case 'Rejected':
      return 'bad';
    default:
      return 'mut';
  }
}

/** Chip colour of one leg's status (the words stay the existing withdrawals.pieces.legStatus.* ones). */
export function legTone(status: WithdrawalLegRes['status'] | string | null | undefined): Tone {
  switch (status) {
    case 'Completed':
      return 'ok';
    case 'Processing':
      return 'info';
    case 'Failed':
      return 'bad';
    case 'ReturnedToWallet':
      return 'warn';
    default:
      // Pending / Skipped / Cancelled / SwitchedToPayNow: nothing is moving on this leg
      return 'mut';
  }
}

const APPROVE_STATUSES = ['Pending', 'Processing', 'RequireManualIntervention'];

export interface AdminActionPlan {
  /** the Approve / Pay remaining button is on screen (the same condition PiecesAdmin always used) */
  showApprove: boolean;
  /** what leads the Action card: the Approve button, the in-flight note, or nothing to do */
  primary: 'approve' | 'sending' | 'none';
  /** the calm "Sending to the bank…" note of this panel; false while Approve itself shows its own notice */
  showLiveNotice: boolean;
  showReject: boolean;
  showCancel: boolean;
}

/**
 * Which ONE action leads. Approve leads whenever the existing availability gate lets it through (a Pending
 * withdrawal, or a Processing one with a leg still to pay). While money is moving and Approve is closed, the
 * in-flight note leads and the (disabled) Approve button stays below it with its own reason. Reject and Cancel
 * are always secondary and appear exactly when canRejectPieces / canCancelPieces say so.
 */
export function adminActionPlan(
  w: WithdrawalRes,
  state: ApprovalState,
  currentUserId: string | null | undefined,
): AdminActionPlan {
  const status = w.principal.status.status ?? '';
  const showApprove = APPROVE_STATUSES.includes(status);
  const live = withdrawalInFlight(w);
  const open = showApprove && piecesApproveAvailability(w, state).allowed;
  // ApprovePiecesWithdrawal draws its own ApprovalNotice while the lock waits for a read (unknown / refreshing)
  const approveHasNotice = state === 'unknown' || state === 'refreshing';
  return {
    showApprove,
    primary: open ? 'approve' : live ? 'sending' : showApprove ? 'approve' : 'none',
    showLiveNotice: live && !approveHasNotice,
    showReject: canRejectPieces(w),
    showCancel: canCancelPieces(w, currentUserId),
  };
}

const cents = (n: number): number => Math.round(n * 100) / 100;

/** What an Approve press would pay out, as the dialog lists it: the net of every executable, non-absorbed leg. */
export function approvePayAmount(w: WithdrawalRes): number | null {
  const legs = executableLegs(w).filter(l => !l.absorbedByFee);
  if (legs.length === 0) return null;
  const total = cents(legs.reduce((s, l) => s + l.net, 0));
  return total > 0 ? total : null;
}

export interface WithdrawalTotals {
  requested: number;
  fee: number;
  receives: number;
}

/**
 * Requested / fee / user receives of the header. The legs are the source of truth for fee and net, and a
 * withdrawal whose legs do not add up to the requested amount shows only what is known (null), never a guess.
 */
export function withdrawalTotals(w: WithdrawalRes): WithdrawalTotals | null {
  const legs = legsOf(w);
  if (legs.length === 0) return null;
  const requested = w.principal.record.amount;
  const gross = cents(legs.reduce((s, l) => s + l.gross, 0));
  if (cents(requested) !== gross) return null;
  return {
    requested,
    fee: cents(legs.reduce((s, l) => s + l.fee, 0)),
    receives: cents(legs.reduce((s, l) => s + l.net, 0)),
  };
}

/** Two letters for the avatar: first letters of the first two words of the username, else its first two characters. */
export function initials(name: string | null | undefined): string {
  const s = (name ?? '').trim();
  if (!s) return '?';
  const words = s.split(/[\s._-]+/).filter(Boolean);
  const out = words.length >= 2 ? words[0][0] + words[1][0] : s.slice(0, 2);
  return out.toUpperCase();
}
