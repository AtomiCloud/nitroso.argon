import type { WithdrawalLegRes, WithdrawalRes } from '$lib/api/core/data-contracts';
import type { ApprovalStorage } from '../approval';

/**
 * The durable evidence of an Approve attempt: which legs were submitted and the status each had. It
 * outlives the dialog, the reload and every refresh path (Refresh status, Re-sync, leg repairs), and
 * is consulted by the approval policy itself, so no path can re-open Approve on a snapshot that does
 * not show the submitted legs having moved on.
 */
export interface ApproveAttempt {
  legs: { id: string; status: string }[];
}

const keyFor = (id: string): string => `withdrawal-approve-attempt:${id}`;

function sessionStorageOrNull(): ApprovalStorage | null {
  try {
    return typeof window === 'undefined' ? null : window.sessionStorage;
  } catch {
    return null;
  }
}

export function readApproveAttempt(
  id: string,
  storage: ApprovalStorage | null = sessionStorageOrNull(),
): ApproveAttempt | null {
  try {
    const raw = storage?.getItem(keyFor(id));
    if (!raw) return null;
    const a = JSON.parse(raw) as ApproveAttempt;
    return Array.isArray(a?.legs) && a.legs.every(l => typeof l?.id === 'string' && typeof l?.status === 'string')
      ? a
      : // an unreadable marker is treated as an attempt we cannot prove settled
        { legs: [] };
  } catch {
    return null;
  }
}

export function writeApproveAttempt(
  id: string,
  attempt: ApproveAttempt | null,
  storage: ApprovalStorage | null = sessionStorageOrNull(),
): void {
  try {
    if (attempt === null) storage?.removeItem(keyFor(id));
    else storage?.setItem(keyFor(id), JSON.stringify(attempt));
  } catch {
    // nothing to do: the approval lock itself fails closed without storage
  }
}

/**
 * Is the submitted attempt still unsettled in this snapshot? It is while ANY submitted leg is still
 * exactly as submitted (same status, still executable): the request may be completing, or a re-drive
 * is still pending. An unreadable marker (no legs listed) is never settled by a snapshot.
 */
export function attemptUnresolved(
  w: WithdrawalRes,
  attempt: ApproveAttempt,
  isExecutable: (leg: WithdrawalLegRes) => boolean,
): boolean {
  if (attempt.legs.length === 0) return true;
  return attempt.legs.some(a => (w.legs ?? []).some(l => l.id === a.id && l.status === a.status && isExecutable(l)));
}

/** Did a submitted (non re-drive) leg visibly start? Its status moved on, or a refund / payout now exists. */
export function legStarted(fresh: WithdrawalRes, reviewed: { legId: string; status: string }): boolean {
  const now = (fresh.legs ?? []).find(l => l.id === reviewed.legId);
  return !!now && (now.status !== reviewed.status || now.refund != null || now.payout != null);
}
