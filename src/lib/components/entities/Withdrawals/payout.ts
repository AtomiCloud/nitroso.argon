import type { WithdrawalPayoutRes, WithdrawalPrincipalRes } from '$lib/api/core/data-contracts';
import { isCardRefund } from './withdrawal';

/**
 * Pure helpers for the Airwallex PayNow payout shown on a withdrawal: the
 * status → label mapping, PayNow masking, payee-name validation. Kept free of
 * Svelte/i18n so they are unit-testable; components translate the keys.
 */

/**
 * Where a PayNow payout is, in the words an admin cares about.
 * - none: nothing to show (card refund, or not approved yet)
 * - sending: approved; the transfer is being created or is in flight
 * - awaitingApproval: the transfer exists but someone must approve it in the
 *   Airwallex portal (gateway status IN_APPROVAL)
 * - paid: Airwallex confirms the money was sent
 * - failed: Airwallex definitively rejected/failed it
 * - unknown: parked after inconclusive checks; the transfer may still be live
 */
export type PayoutStage = 'none' | 'sending' | 'awaitingApproval' | 'paid' | 'failed' | 'unknown';

const PAID_STATES = new Set(['PAID', 'SETTLED']);
const FAILED_STATES = new Set(['FAILED', 'CANCELLED', 'CANCELED', 'REJECTED', 'RETURNED', 'DECLINED', 'EXPIRED']);

type StageInput = {
  status: Pick<WithdrawalPrincipalRes['status'], 'status'>;
  record: Pick<WithdrawalPrincipalRes['record'], 'method'>;
  payout?: Pick<
    WithdrawalPayoutRes,
    'transferId' | 'gatewayStatus' | 'lastError' | 'postSettlementFailure' | 'definitivelyFailed'
  > | null;
};

/** Missing evidence is never permission to send or mark another payment. */
export function canResolveFailedPayNow(w: StageInput): boolean {
  return (
    !isCardRefund(w.record) &&
    w.status.status === 'RequireManualIntervention' &&
    w.payout?.definitivelyFailed === true &&
    w.payout?.postSettlementFailure !== true
  );
}

/**
 * Pure: the stage of a PayNow withdrawal's payout. Completed always wins
 * (zinc only completes once the money is paid or an admin marked it paid);
 * after that, a failed gateway state or a recorded error beats an in-flight
 * one, so a stale "PROCESSING" can never hide a failure.
 */
export function payoutStage(w: StageInput): PayoutStage {
  if (isCardRefund(w.record)) return 'none';
  if (w.payout?.postSettlementFailure === true) return 'failed';
  const status = w.status.status ?? '';
  if (status === 'Completed') return w.payout ? 'paid' : 'none';
  const gateway = (w.payout?.gatewayStatus ?? '').trim().toUpperCase();
  // zinc returns a withdrawal to Pending when the gateway definitively refused
  // to create the transfer; surface that error so the admin can fix and retry
  if (status === 'Pending') return w.payout?.lastError?.trim() ? 'failed' : 'none';
  if (status === 'Cancel' || status === 'Rejected') return 'none';
  // lastError alone does NOT make an in-flight payout failed: zinc also
  // records transient lookup failures there while the transfer is still live,
  // so only a parked withdrawal or a failed gateway state counts
  if (status === 'RequireManualIntervention') return canResolveFailedPayNow(w) ? 'failed' : 'unknown';
  if (FAILED_STATES.has(gateway)) return 'failed';
  if (PAID_STATES.has(gateway)) return 'paid';
  if (gateway === 'IN_APPROVAL') return 'awaitingApproval';
  // Processing: no transfer yet, or any other in-flight state
  // (PROCESSING / SENT / DISPATCHED / ...)
  return status === 'Processing' ? 'sending' : 'none';
}

export const PAYOUT_STAGE_I18N: Record<Exclude<PayoutStage, 'none'>, string> = {
  sending: 'withdrawals.payout.stage.sending',
  awaitingApproval: 'withdrawals.payout.stage.awaitingApproval',
  paid: 'withdrawals.payout.stage.paid',
  failed: 'withdrawals.payout.stage.failed',
  unknown: 'withdrawals.payout.stage.unknown',
};

export const PAYOUT_STAGE_BADGE: Record<Exclude<PayoutStage, 'none'>, string> = {
  sending: 'bg-blue-500',
  awaitingApproval: 'bg-amber-500',
  paid: 'bg-green-500',
  failed: 'bg-rose-600',
  unknown: 'bg-amber-500',
};

/**
 * In-flight and parked PayNow attempts can be reconciled without another payment. Legacy CARD refunds too
 * (zinc #110: reconcile re-checks every fragment at the gateway and recovers a lost refund id), but only while
 * they are Processing: zinc's Reconcile refuses a parked (RequireManualIntervention) card withdrawal with a 400.
 */
export function canRefreshPayout(w: StageInput): boolean {
  if (isCardRefund(w.record)) return w.status.status === 'Processing';
  const stage = payoutStage(w);
  // any Processing PayNow withdrawal can be re-checked (even one whose gateway
  // state reads failed without a transfer id, after an ambiguous re-drive)
  return (
    !isCardRefund(w.record) &&
    (w.status.status === 'RequireManualIntervention' || (w.status.status === 'Processing' && stage !== 'paid'))
  );
}

/**
 * Mask a PayNow mobile number for display: `+65-XXXX1234` (last four visible).
 * Anything that is not an 8-digit number is masked to its last four digits
 * (or fully, if shorter) rather than echoed in full.
 */
export function maskPayNow(number: string | null | undefined): string {
  const digits = (number ?? '').replace(/\D/g, '');
  if (digits.length === 0) return '';
  const last4 = digits.length >= 4 ? digits.slice(-4) : '';
  return `+65-XXXX${last4}`;
}

export const PAYEE_NAME_MIN = 2;
export const PAYEE_NAME_MAX = 140;
// letters (any script, with combining marks), plain spaces and . , ' - / @ & ( ),
// at least one letter (mirrors zinc's \A[\p{L}\p{M} .,'/@&()\-]+\z — a plain
// space only, straight apostrophe). Combining marks matter: the name the user
// typed at request time (Thai, Hindi, decomposed accents…) prefills this field.
const PAYEE_NAME_CHARS = /^[\p{L}\p{M} .,'/@&()-]+$/u;
const HAS_LETTER = /\p{L}/u;

export type PayeeNameError = 'required' | 'tooShort' | 'tooLong' | 'invalidChars';

/**
 * Mirrors zinc's payee-name rule (2–140 chars; letters, spaces and . , ' - / @ & ( )).
 * Returns null when valid. The server re-validates; this is instant feedback.
 */
export function validatePayeeName(name: string | null | undefined): PayeeNameError | null {
  const v = (name ?? '').trim();
  if (v.length === 0) return 'required';
  if (v.length < PAYEE_NAME_MIN) return 'tooShort';
  if (v.length > PAYEE_NAME_MAX) return 'tooLong';
  if (!PAYEE_NAME_CHARS.test(v) || !HAS_LETTER.test(v)) return 'invalidChars';
  return null;
}

/** Collapse repeated whitespace so " Tan   Ah Kow " is sent as "Tan Ah Kow". */
export { normalizePayeeName } from './withdrawal';

/** True when a problem-details error is zinc's `payee_name_required`. */
export function isPayeeNameRequired(e: { type?: string | null } | null | undefined): boolean {
  return !!e?.type?.includes('payee_name_required');
}

/** True when a problem-details error is zinc's `payee_name_invalid`. */
export function isPayeeNameInvalid(e: { type?: string | null } | null | undefined): boolean {
  return !!e?.type?.includes('payee_name_invalid');
}

/**
 * Airwallex paid the transfer and then failed it (late bank rejection). Every
 * automatic or one-click money action must stay off: only manual finance
 * reconciliation can resolve it.
 */
export function isPostSettlementFailure(w: {
  record: Pick<WithdrawalPrincipalRes['record'], 'method'>;
  payout?: Pick<WithdrawalPayoutRes, 'postSettlementFailure'> | null;
}): boolean {
  return !isCardRefund(w.record) && w.payout?.postSettlementFailure === true;
}

/** The signed payout-receipt PDF url, or null when no receipt has been generated. */
export function payoutReceiptUrl(
  w: Pick<WithdrawalPrincipalRes, 'payoutReceipt'> & {
    payout?: Pick<WithdrawalPayoutRes, 'postSettlementFailure'> | null;
  },
): string | null {
  // a receipt for a payout that was later rejected would be misleading
  if (w.payout?.postSettlementFailure === true) return null;
  const url = w.payoutReceipt?.url?.trim();
  return url ? url : null;
}

/** Trimmed `lastError`, or null. */
export function payoutError(payout: Pick<WithdrawalPayoutRes, 'lastError'> | null | undefined): string | null {
  const msg = payout?.lastError?.trim();
  return msg ? msg : null;
}
