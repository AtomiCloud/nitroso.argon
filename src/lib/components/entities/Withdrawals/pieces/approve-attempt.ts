import type { WithdrawalLegRes, WithdrawalRes } from '$lib/api/core/data-contracts';
import type { ApprovalStorage } from '../approval';

/**
 * The durable evidence of an Approve attempt: which legs were submitted and the status each had. It
 * outlives the dialog, the reload and every refresh path (Refresh status, Re-sync, leg repairs), and
 * is consulted by the approval policy itself, so no path can re-open Approve on a snapshot that does
 * not show the submitted legs having moved on.
 */
export interface AttemptLeg {
  id: string;
  status: string;
  /** payout.attempt at submission (0 when there was no payout): a retried PayNow leg is 'started' only when this advances */
  attempt: number;
  /** a refund / payout already existed at submission */
  hadRefund: boolean;
  hadPayout: boolean;
}

export interface ApproveAttempt {
  legs: AttemptLeg[];
}

/** The evidence to keep for a leg that is about to be submitted. */
export const attemptLegOf = (l: WithdrawalLegRes): AttemptLeg => ({
  id: l.id,
  status: l.status,
  attempt: l.payout?.attempt ?? 0,
  hadRefund: l.refund != null,
  hadPayout: l.payout != null,
});

/** Is this leg still exactly as it was submitted (nothing visibly happened to it)? */
const asSubmitted = (l: WithdrawalLegRes, a: AttemptLeg): boolean =>
  l.status === a.status &&
  (l.payout?.attempt ?? 0) === a.attempt &&
  (l.refund != null) === a.hadRefund &&
  (l.payout != null) === a.hadPayout;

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
    return Array.isArray(a?.legs) &&
      a.legs.every(
        l =>
          typeof l?.id === 'string' &&
          typeof l?.status === 'string' &&
          Number.isFinite(l?.attempt) &&
          typeof l?.hadRefund === 'boolean' &&
          typeof l?.hadPayout === 'boolean',
      )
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
  return attempt.legs.some(a => {
    const now = (w.legs ?? []).find(l => l.id === a.id);
    // a submitted leg that is missing from a fresh read proves nothing: fail closed
    if (!now) return true;
    return asSubmitted(now, a) && isExecutable(now);
  });
}

/**
 * Did a submitted (non re-drive) leg visibly start? Its status moved on, a refund / payout appeared that
 * was not there, or the payout attempt number advanced (a retried PayNow leg: its OLD failed payout is not
 * evidence that anything happened this time).
 */
export function legStarted(fresh: WithdrawalRes, submitted: AttemptLeg): boolean {
  const now = (fresh.legs ?? []).find(l => l.id === submitted.id);
  return !!now && !asSubmitted(now, submitted);
}
