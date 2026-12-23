import type {
  WithdrawalLegRes,
  WithdrawalPayoutRes,
  WithdrawalRefundRes,
  WithdrawalRes,
} from '$lib/api/core/data-contracts';
import {
  isPiecesFlow,
  parseWithdrawalPrincipal,
  payoutIsValid,
  ApprovalSafety,
  type ApprovalPolicy,
  type ApprovalState,
} from '../approval';
import { payoutReceiptUrl, type PayoutStage } from '../payout';
import { refundProgress, type RefundProgress } from '../withdrawal';
import { cardLabel } from './badges';
import { attemptUnresolved, readApproveAttempt, writeApproveAttempt } from './approve-attempt';

const object = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);
const LEG_STATUSES = [
  'Pending',
  'Processing',
  'Completed',
  'Failed',
  'SwitchedToPayNow',
  'Cancelled',
  'Skipped',
  // contract v2.0: a card refund definitively failed and its gross went back to the wallet (same pieces)
  'ReturnedToWallet',
];
/** legs that will never carry money again: never executed, never counted as live */
const RETIRED_LEG_STATUSES = new Set(['SwitchedToPayNow', 'Cancelled', 'Skipped', 'ReturnedToWallet']);
const TERMINAL_WITHDRAWAL = new Set(['Completed', 'Cancel', 'Rejected']);

export const isPiecesWithdrawal = (w: { principal: { flow?: unknown } } | null | undefined): boolean =>
  isPiecesFlow(w?.principal);

/**
 * Contract v2.0: a withdrawal made from ONE source (a card, or PayNow) names it on
 * `principal.source`. Such a withdrawal never mixes rails: a failed card leg goes back to the
 * wallet (ReturnedToWallet) and is never switched to PayNow.
 */
export const isSingleSource = (w: Pick<WithdrawalRes, 'principal'> | null | undefined): boolean => {
  const src = (w?.principal as { source?: unknown } | undefined)?.source;
  return object(src) && typeof src.key === 'string' && src.key !== '';
};

/**
 * Z8: a single-source card leg whose refund definitively failed is returned to the wallet automatically.
 * While Airwallex has not yet confirmed the failure the withdrawal stays Processing with this reason
 * (tin retries every 6 hours); after 3 days it parks as RequireManualIntervention with
 * {@link CARD_REFUND_RETURN_STUCK}.
 */
export const CARD_REFUND_RETURNING = 'card_refund_returning';
export const CARD_REFUND_RETURN_STUCK = 'card_refund_return_stuck';

/** The money of a failed card leg is on its way back to the wallet: nothing may be paid by hand now. */
export const isReturningToWallet = (w: Pick<WithdrawalRes, 'principal'>): boolean =>
  w.principal.manualReason === CARD_REFUND_RETURNING;

/** Where a single-source withdrawal goes: the card ("Visa •••• 4242", '' if unknown) or PayNow; null for older ones. */
export function withdrawalSource(
  w: Pick<WithdrawalRes, 'principal'>,
): { kind: 'card'; cardLabel: string } | { kind: 'paynow' } | null {
  if (!isSingleSource(w)) return null;
  const src = w.principal.source!;
  if (src.kind === 'paynow' || src.key === 'paynow') return { kind: 'paynow' };
  return { kind: 'card', cardLabel: cardLabel(src.card) };
}

function validRefund(r: unknown): boolean {
  return (
    object(r) &&
    typeof r.paymentIntentId === 'string' &&
    finite(r.amount) &&
    typeof r.status === 'string' &&
    typeof r.createdAt === 'string' &&
    Number.isFinite(Date.parse(r.createdAt))
  );
}

function validSlice(x: unknown): boolean {
  return (
    object(x) &&
    typeof x.lotId === 'string' &&
    centsAmount(x.amount) &&
    x.amount > 0 &&
    typeof x.source === 'string' &&
    typeof x.pieceCreatedAt === 'string'
  );
}

function validLeg(leg: unknown): leg is WithdrawalLegRes {
  if (!object(leg)) return false;
  if (typeof leg.id !== 'string' || !leg.id) return false;
  if (leg.rail !== 'Card' && leg.rail !== 'PayNow') return false;
  if (typeof leg.status !== 'string' || !LEG_STATUSES.includes(leg.status)) return false;
  if (typeof leg.absorbedByFee !== 'boolean' || typeof leg.verified !== 'boolean') return false;
  // the safety fields must be PRESENT: an omitted refund/payout/flag is not evidence that nothing happened
  if (typeof leg.definitivelyFailed !== 'boolean' || typeof leg.railChanged !== 'boolean') return false;
  if (typeof leg.executable !== 'boolean' || typeof leg.postSettlementFailure !== 'boolean') return false;
  if (leg.redrivableUntil != null && typeof leg.redrivableUntil !== 'string') return false;
  // zinc #106: the manual-claim / late-settlement flags are optional (older servers omit them) but never malformed
  if (leg.manualClaimed != null && typeof leg.manualClaimed !== 'boolean') return false;
  if (leg.lateSettlementOpen != null && typeof leg.lateSettlementOpen !== 'boolean') return false;
  if (!nullableText(leg.manualClaimedBy) || !nullableText(leg.manualClaimNote) || !nullableText(leg.lateResolutionNote))
    return false;
  if (!nullableText(leg.unknownRefundRequestKey)) return false;
  if (!nullableDate(leg.manualClaimedAt) || !nullableDate(leg.lateSettledAt) || !nullableDate(leg.lateResolvedAt))
    return false;
  if (!('refund' in leg) || !('payout' in leg)) return false;
  if (!centsAmount(leg.gross) || !centsAmount(leg.fee) || !centsAmount(leg.net)) return false;
  // gross - fee = net, exactly, in cents
  if (c(leg.gross) - c(leg.fee) !== c(leg.net)) return false;
  if (!Array.isArray(leg.slices) || !leg.slices.every(validSlice)) return false;
  // absorbed by the fee <=> nothing left of it
  if (leg.absorbedByFee && c(leg.net as number) !== 0) return false;
  // a leg that carries money has money; a PayNow beneficiary is two well-formed strings
  if (!leg.absorbedByFee && !(c(leg.gross as number) > 0)) return false;
  if (leg.payNow != null && !validBeneficiary(leg.payNow)) return false;
  // an ordinary leg is funded by slices that add up to its gross (a leg moved to PayNow keeps only its fee;
  // a leg returned to the wallet gave its slices back)
  if (!leg.absorbedByFee && leg.status !== 'SwitchedToPayNow' && leg.status !== 'ReturnedToWallet') {
    const total = (leg.slices as { amount: number }[]).reduce((acc, x) => acc + c(x.amount), 0);
    if (total !== c(leg.gross as number)) return false;
  }
  if (leg.refund != null && !validRefund(leg.refund)) return false;
  if (leg.payout != null && !payoutIsValid(leg.payout)) return false;
  // contract v1.9: a refund exists only on a card leg, a payout only on a PayNow leg
  if (leg.rail === 'Card' && leg.payout != null) return false;
  if (leg.rail === 'PayNow' && leg.refund != null) return false;
  // `definitivelyFailed` is THE server-computed failure signal: only a Failed leg has it, never a Completed one
  if (leg.definitivelyFailed) {
    if (leg.status !== 'Failed' && leg.status !== 'ReturnedToWallet') return false;
    if ((leg.refund as { status?: string } | null)?.status === 'Settled') return false;
  }
  return true;
}

function validBeneficiary(b: unknown): boolean {
  if (!object(b)) return false;
  // zinc sends {fullName: null, phone: null} when no beneficiary is stored (e.g. a fee-absorbed PayNow leg): that is "no details", not malformed
  if (b.fullName == null && b.phone == null) return true;
  return typeof b.fullName === 'string' && typeof b.phone === 'string' && /^\+65-[89]\d{7}$/.test(b.phone);
}

/** Cents of a leg, for the completeness check only. */
const c = (n: number): number => Math.round(n * 100);
/** a non-negative amount with at most 2 decimals that converts to safe integer cents */
const centsAmount = (v: unknown): v is number =>
  finite(v) && v >= 0 && Number.isSafeInteger(Math.round(v * 100)) && Math.abs(v * 100 - Math.round(v * 100)) < 1e-6;
const nullableText = (v: unknown): boolean => v == null || typeof v === 'string';
const nullableDate = (v: unknown): boolean => v == null || (typeof v === 'string' && Number.isFinite(Date.parse(v)));

/**
 * Validate a full Pieces withdrawal payload (principal + legs). Anything partial
 * is refused, so a truncated response can never prove another payment is safe:
 * every safety field must be present, ids unique, and the legs that still carry
 * money must add up to the withdrawal's total (a missing sibling is caught).
 */
export function parsePiecesWithdrawal(value: unknown): WithdrawalRes | null {
  if (!object(value)) return null;
  const principal = parseWithdrawalPrincipal(value.principal);
  if (!principal || !isPiecesFlow(principal)) return null;
  if (!Array.isArray(value.legs) || !value.legs.every(validLeg)) return null;
  const legs = value.legs as WithdrawalLegRes[];
  if (new Set(legs.map(l => l.id)).size !== legs.length) return null;
  // principal.verified is informational (v1.14); what gates Approve is each executable leg's own flag
  if (principal.verified != null && typeof principal.verified !== 'boolean') return null;
  if (!centsAmount(principal.record.amount)) return null;
  // render-bound beneficiary fields must be what they claim to be
  if (
    !nullableText(principal.payNowFullName) ||
    !nullableText(principal.payNowPhone) ||
    !nullableText(principal.manualReason)
  )
    return null;
  // a leg that will (or did) carry money names the pieces that fund it
  if (legs.some(l => !l.absorbedByFee && !RETIRED_LEG_STATUSES.has(l.status) && l.slices.length === 0)) return null;
  // the legs add up to the withdrawal EXACTLY: every leg that was not moved counts its gross, a leg moved to
  // PayNow keeps only the fee it had been charged (its net now sits in the leg that took it over, fee 0)
  const carried = legs.filter(l => l.status !== 'SwitchedToPayNow').reduce((acc, l) => acc + c(l.gross), 0);
  const keptFees = legs.filter(l => l.status === 'SwitchedToPayNow').reduce((acc, l) => acc + c(l.fee), 0);
  // v2.0 leaves open whether record.amount keeps the gross of a leg returned to the wallet: accept either reading
  const returned = legs.filter(l => l.status === 'ReturnedToWallet').reduce((acc, l) => acc + c(l.gross), 0);
  const total = c(principal.record.amount);
  if (carried + keptFees !== total && !(returned > 0 && carried - returned + keptFees === total)) return null;
  return value as unknown as WithdrawalRes;
}

export const legsOf = (w: Pick<WithdrawalRes, 'legs'>): WithdrawalLegRes[] => w.legs ?? [];

// ---------------------------------------------------------------------------
// Approve gate (keeps 393's rules, per leg)
// ---------------------------------------------------------------------------

export type ApproveBlockReason =
  | 'invalid'
  | 'status'
  | 'noLegs'
  | 'nothingToPay'
  | 'inFlight'
  | 'needsLegResolution'
  /** v2.0 single source: a failed card leg can only be marked paid (no switch to PayNow) */
  | 'needsLegResolutionSingle'
  | 'railChanged'
  /** v2.0 single source: the card can no longer take the refund and cannot be switched to PayNow */
  | 'railChangedSingle'
  | 'postSettlement'
  | 'unverified'
  | 'noDetails';

export type ApproveGate = { allowed: true; reason: null } | { allowed: false; reason: ApproveBlockReason };

const blocked = (reason: ApproveBlockReason): ApproveGate => ({ allowed: false, reason });

const APPROVABLE_STATUSES = new Set(['Pending', 'Processing', 'RequireManualIntervention']);

/** Has this leg been claimed / started? Any refund or payout, or any status beyond Pending, counts. */
const hasStarted = (leg: WithdrawalLegRes): boolean =>
  leg.refund != null || leg.payout != null || leg.status !== 'Pending';

/**
 * Is this leg one Approve would execute now? The SERVER decides (`executable`, v1.11:
 * a Pending non-absorbed leg, or a Processing + unconfirmed leg inside its same-attempt
 * re-drive window); argon only adds sanity checks on top, never extra permission:
 * absorbed / retired legs and a post-settlement failure are never executed.
 */
export function isExecutableLeg(leg: WithdrawalLegRes): boolean {
  if (leg.executable !== true || leg.absorbedByFee || RETIRED_LEG_STATUSES.has(leg.status)) return false;
  if (leg.postSettlementFailure === true || leg.payout?.postSettlementFailure === true) return false;
  if (leg.status === 'Pending') {
    if (leg.refund != null) return false;
    if (leg.payout != null) return isRetryAfterDefiniteFailure(leg);
    return !leg.definitivelyFailed;
  }
  // Processing + unconfirmed inside its same-attempt re-drive window: the server owns that decision
  // (its clock and its notion of "confirmed"), so argon does not second-guess it with its own
  return leg.status === 'Processing';
}

/** A Pending PayNow leg whose earlier attempt Airwallex DEFINITIVELY failed may be sent again. */
const isRetryAfterDefiniteFailure = (leg: WithdrawalLegRes): boolean =>
  leg.rail === 'PayNow' && leg.payout?.definitivelyFailed === true && leg.payout?.postSettlementFailure !== true;

/** The legs a press of Approve would pay (disclosed to the admin and sent as expectedLegs). */
export const executableLegs = (w: WithdrawalRes): WithdrawalLegRes[] => legsOf(w).filter(l => isExecutableLeg(l));

/**
 * Is it safe to press Approve? (contract v1.11) Allowed on a Pending, or a Processing /
 * RequireManualIntervention, withdrawal with at least one executable leg. Legs that are in
 * flight, done, failed or retired only block themselves (their slices are disjoint).
 * Always: a post-settlement failure anywhere stops one-click payments (finance reconciles by
 * hand), an executable card leg whose rail changed must be switched first, and every leg that
 * will execute must be verified and have its beneficiary. Ignores the ambiguous-response lock;
 * see {@link piecesApprovalPolicy}.
 */
export function piecesApproveGate(w: WithdrawalRes): ApproveGate {
  if (!parsePiecesWithdrawal(w)) return blocked('invalid');
  const status = w.principal.status.status ?? '';
  if (!APPROVABLE_STATUSES.has(status)) return blocked('status');
  const live = legsOf(w).filter(l => !l.absorbedByFee && !RETIRED_LEG_STATUSES.has(l.status));
  if (live.length === 0) return blocked('noLegs');
  // a post-settlement failure anywhere: per-leg flag (both rails) or the withdrawal-level reason
  if (
    legsOf(w).some(l => l.postSettlementFailure === true || l.payout?.postSettlementFailure === true) ||
    (w.principal.manualReason ?? '').toLowerCase().includes('post_settlement')
  )
    return blocked('postSettlement');
  const exec = executableLegs(w);
  if (exec.length === 0) return blocked('nothingToPay');
  // contract: on a Processing / parked withdrawal at least one non-absorbed leg must still be Pending
  if (status !== 'Pending' && !exec.some(l => l.status === 'Pending')) return blocked('nothingToPay');
  // a Pending card leg that can no longer use the card: switch it first
  const single = isSingleSource(w);
  if (exec.some(l => l.rail === 'Card' && l.railChanged === true))
    return blocked(single ? 'railChangedSingle' : 'railChanged');
  // a failed card leg of a still-Pending withdrawal is resolved (switch / mark paid) before paying the rest
  if (status === 'Pending' && live.some(l => l.rail === 'Card' && l.definitivelyFailed))
    return blocked(single ? 'needsLegResolutionSingle' : 'needsLegResolution');
  if (exec.some(l => !l.verified)) return blocked('unverified');
  if (exec.some(l => l.rail === 'PayNow' && !legBeneficiary(l))) return blocked('noDetails');
  return { allowed: true, reason: null };
}

/** A PayNow leg's effective beneficiary as published by zinc (frozen at transfer creation, else the stored details). */
export function legBeneficiary(leg: WithdrawalLegRes): { fullName: string; phone: string } | null {
  const fullName = (leg.payNow?.fullName ?? '').trim();
  const phone = (leg.payNow?.phone ?? '').trim();
  return fullName && phone ? { fullName, phone } : null;
}

export const piecesApprovalPolicy: ApprovalPolicy<WithdrawalRes> = {
  parse: parsePiecesWithdrawal,
  canApprove: w => {
    // an earlier attempt that this snapshot does not show settling keeps Approve closed, on EVERY refresh path
    const attempt = readApproveAttempt(w.principal.id);
    if (attempt) {
      if (attemptUnresolved(w, attempt, l => isExecutableLeg(l))) return false;
      writeApproveAttempt(w.principal.id, null);
    }
    return piecesApproveGate(w).allowed;
  },
  idOf: w => w.principal.id,
};

/**
 * Approve button state. Any unread or in-flight outcome is a plain "locked". A
 * `blocked` approval (a fresh GET showed payments started, or an earlier
 * attempt was refused) still shows the real evidence reason when the current
 * data has one, so the admin can see what to fix.
 */
export function piecesApproveAvailability(
  w: WithdrawalRes,
  state: ApprovalState,
): ApproveGate | { allowed: false; reason: 'locked' } {
  if (state === 'ready') return piecesApproveGate(w);
  if (state === 'blocked') {
    const gate = piecesApproveGate(w);
    return gate.allowed ? { allowed: false, reason: 'locked' } : gate;
  }
  return { allowed: false, reason: 'locked' };
}

// ---------------------------------------------------------------------------
// Per-leg admin actions
// ---------------------------------------------------------------------------

export type LegAction = 'switchToPayNow' | 'markPaid' | 'claimManual' | 'releaseManual' | 'resolveLate';
export type LegActionBlockReason =
  | 'invalid'
  | 'terminal'
  | 'notFailed'
  | 'wrongRail'
  | 'postSettlement'
  | 'locked'
  | 'unverified'
  /** v2.0: a single-source withdrawal never switches a card leg to PayNow */
  | 'singleSource'
  /** the failed card money is being returned to the wallet automatically: paying by hand now could pay twice */
  | 'returning'
  /** pay by hand: the part is held for a hand payment: it is paid through Pay by hand, or released first */
  | 'held'
  /** card money paid out as cash (mark paid, switch to PayNow, claim): owner only */
  | 'ownerOnly'
  /** zinc #106: a failed single-source card leg can only be paid by hand once an admin has CLAIMED it (manual_claim_required) */
  | 'claimRequired'
  /** claim: the leg is not a failed, unreturned single-source card leg, or is already claimed / has an open late settlement */
  | 'notClaimable'
  /** release: nothing is claimed on this leg */
  | 'notClaimed'
  /** resolve: no open late settlement on this leg */
  | 'noLateSettlement';

/**
 * Is this PayNow part funded by CARD money (any slice from a card lot, which includes a part a card part was switched onto,
 * or a part Approve refused as leg_rail_changed)? Paying it out as cash is a cash-out of card money: OWNER only, with the
 * red warning, the tick and a typed reason (zinc enforces the same, strictly, from the slices).
 */
export const cardMoneyOnPayNow = (
  leg: Pick<WithdrawalLegRes, 'rail'> & Partial<Pick<WithdrawalLegRes, 'railChanged' | 'slices'>>,
): boolean => leg.rail === 'PayNow' && (leg.railChanged === true || (leg.slices ?? []).some(s => s.source === 'Card'));

/** Card money paid out as cash: a CARD part, or a PayNow part funded by card money. */
export const isCardCashOutLeg = (
  leg: Pick<WithdrawalLegRes, 'rail'> & Partial<Pick<WithdrawalLegRes, 'railChanged' | 'slices'>>,
): boolean => leg.rail === 'Card' || cardMoneyOnPayNow(leg);

export type LegActionGate = { allowed: true; reason: null } | { allowed: false; reason: LegActionBlockReason };

/**
 * Switch to PayNow / Mark paid exist only for a leg Airwallex DEFINITIVELY
 * failed (the server says `definitivelyFailed`; its absence is never
 * permission). Switch is for card legs (a still-Pending card leg whose rail
 * changed may also be switched); Mark paid for a failed card leg or a
 * failed PayNow leg (and never after a post-settlement failure — that is
 * finance's manual reconciliation).
 */
export function legActionGate(
  w: WithdrawalRes,
  legId: string,
  action: LegAction,
  state: ApprovalState,
  legLocked = false,
  viewerIsOwner = true,
): LegActionGate {
  const no = (reason: LegActionBlockReason): LegActionGate => ({ allowed: false, reason });
  if (!parsePiecesWithdrawal(w)) return no('invalid');
  const leg = legsOf(w).find(l => l.id === legId);
  if (!leg) return no('invalid');
  if (TERMINAL_WITHDRAWAL.has(w.principal.status.status ?? '')) return no('terminal');
  // a part held for a hand payment is paid through Pay by hand (or released first): never marked paid the old way
  if (leg.handHeld === true && (action === 'markPaid' || action === 'switchToPayNow')) return no('held');

  if (state === 'submitting' || state === 'refreshing' || state === 'unknown' || legLocked) return no('locked');
  if (leg.postSettlementFailure === true || leg.payout?.postSettlementFailure === true) return no('postSettlement');
  // locked until zinc either returns the money or parks it as card_refund_return_stuck
  if (action === 'markPaid' && isReturningToWallet(w)) return no('returning');
  if (action === 'switchToPayNow' && leg.rail !== 'Card') return no('wrongRail');
  if (action === 'switchToPayNow' && isSingleSource(w)) return no('singleSource');
  // switching turns CARD money into a PayNow payout: owner only, with a reason (zinc answers 403 to anyone else)
  if (action === 'switchToPayNow' && !viewerIsOwner) return no('ownerOnly');
  // a Pending card leg whose rail changed may be switched (never marked paid: nothing was attempted)
  const railChangedPending =
    action === 'switchToPayNow' &&
    leg.rail === 'Card' &&
    leg.status === 'Pending' &&
    leg.railChanged === true &&
    leg.refund == null;
  if (!railChangedPending && (leg.definitivelyFailed !== true || leg.status !== 'Failed')) return no('notFailed');
  // zinc #106 (#13): the service refuses MarkPaid of a failed single-source card leg unless the claim is held
  if (action === 'markPaid' && isSingleSource(w) && leg.rail === 'Card' && leg.manualClaimed !== true)
    return no('claimRequired');
  // card money (a CARD part, or a PayNow part funded by card money) marked paid is paid out as cash: owner only (zinc answers 403 to anyone else)
  if (action === 'markPaid' && isCardCashOutLeg(leg) && !viewerIsOwner) return no('ownerOnly');
  return { allowed: true, reason: null };
}

/**
 * zinc #106: the claim / release / resolve-late-settlement actions of a leg.
 *
 * - claimManual: a definitively FAILED card leg of a still-open single-source withdrawal, not claimed yet and
 *   with no late settlement. Claiming suppresses the automatic return to the wallet so the admin can pay by hand.
 * - releaseManual: gives a claimed leg back to the automatic return.
 * - resolveLate: closes the finance incident of a refund that settled after its leg was returned. It works on
 *   an ENDED withdrawal too (a Rejected/Completed one parks as late_settlement_after_return).
 * The server stays authoritative (fresh gateway proof, who holds the claim); these are gates, not permission.
 */
export function manualLegActionGate(
  w: WithdrawalRes,
  legId: string,
  action: 'claimManual' | 'releaseManual' | 'resolveLate',
  state: ApprovalState,
  legLocked = false,
  viewerIsOwner = true,
): LegActionGate {
  const no = (reason: LegActionBlockReason): LegActionGate => ({ allowed: false, reason });
  if (!parsePiecesWithdrawal(w)) return no('invalid');
  const leg = legsOf(w).find(l => l.id === legId);
  if (!leg) return no('invalid');
  if (state === 'submitting' || state === 'refreshing' || state === 'unknown' || legLocked) return no('locked');
  if (action === 'resolveLate')
    // any rail: a PayNow part paid by hand that Airwallex paid later is a late settlement too
    return leg.lateSettlementOpen === true ? { allowed: true, reason: null } : no('noLateSettlement');
  if (TERMINAL_WITHDRAWAL.has(w.principal.status.status ?? '')) return no('terminal');
  if (leg.postSettlementFailure === true || leg.payout?.postSettlementFailure === true) return no('postSettlement');
  if (action === 'releaseManual')
    return leg.rail === 'Card' &&
      leg.manualClaimed === true &&
      leg.status === 'Failed' &&
      leg.lateSettlementOpen !== true
      ? { allowed: true, reason: null }
      : no('notClaimed');
  const claimable =
    isSingleSource(w) &&
    leg.rail === 'Card' &&
    leg.status === 'Failed' &&
    leg.definitivelyFailed === true &&
    leg.manualClaimed !== true &&
    leg.lateSettlementOpen !== true;
  // claiming only exists to pay a failed card part as cash: owner only
  return claimable ? (viewerIsOwner ? { allowed: true, reason: null } : no('ownerOnly')) : no('notClaimable');
}

/**
 * Admin-readable key for the reason a withdrawal is parked (`principal.manualReason`), or null for a reason we
 * have no words for (the raw reason is then shown). zinc #106 adds manual_resolution_claimed and
 * late_settlement_after_return.
 */
const MANUAL_REASONS = new Set([
  'late_settlement_after_return',
  'manual_resolution_claimed',
  'payout_unknown',
  'leg_failed',
  'post_settlement_failure',
  'paynow_details_required',
  CARD_REFUND_RETURNING,
  CARD_REFUND_RETURN_STUCK,
]);
export const manualReasonKey = (reason: string | null | undefined): string | null =>
  reason && MANUAL_REASONS.has(reason) ? `withdrawals.pieces.manualReason.${reason}` : null;

/** A leg with an open late settlement (money left the card AND went back to the wallet): the wallet's withdrawals are frozen. */
export const lateSettlementOpenLegs = (w: Pick<WithdrawalRes, 'legs'>): WithdrawalLegRes[] =>
  legsOf(w).filter(l => l.lateSettlementOpen === true);

/** Re-sync is a read-and-refresh: allowed for any live Pieces withdrawal unless a request is in flight. */
export function resyncAllowed(w: WithdrawalRes, state: ApprovalState): boolean {
  return (
    parsePiecesWithdrawal(w) != null &&
    !TERMINAL_WITHDRAWAL.has(w.principal.status.status ?? '') &&
    state !== 'submitting' &&
    state !== 'refreshing'
  );
}

/** Customer: cancel is for a Pending withdrawal whose legs have not started at all. */
export function customerCanCancelPieces(w: WithdrawalRes): boolean {
  if (!parsePiecesWithdrawal(w) || w.principal.status.status !== 'Pending') return false;
  // legs the server retired (moved to PayNow) or that carry nothing do not matter; every live leg must be untouched
  const live = legsOf(w).filter(l => !l.absorbedByFee && !RETIRED_LEG_STATUSES.has(l.status));
  return live.length > 0 && live.every(l => !hasStarted(l) && !l.definitivelyFailed);
}

/**
 * Cancel on a Pieces withdrawal is the OWNER's own action: zinc's `POST /Withdrawal/{id}/cancel` looks the
 * withdrawal up by the caller's id, so it refuses anyone else (an admin included). The button therefore
 * shows to the signed-in user only on their own withdrawal, admin or not, and never on someone else's.
 */
export function canCancelPieces(w: WithdrawalRes, currentUserId: string | null | undefined): boolean {
  const owner = w.user?.id;
  return !!currentUserId && !!owner && owner === currentUserId && customerCanCancelPieces(w);
}

/**
 * Admin: Reject releases the reserve of a Pieces withdrawal (zinc LegService.Restore, reject = true). zinc
 * accepts it while the withdrawal is Pending or parked (RequireManualIntervention), or Processing only while a
 * failed card leg is on its way back to the wallet, and refuses it as soon as any leg has settled or may still
 * move money (Processing / Completed leg, a post-settlement failure, an unconfirmed started attempt), is held
 * for manual resolution, or has an open late settlement. zinc stays the authority (it also re-proves a
 * definitively failed leg at the gateway); this only hides a button zinc would certainly refuse.
 */
export function canRejectPieces(w: WithdrawalRes): boolean {
  if (!parsePiecesWithdrawal(w)) return false;
  const status = w.principal.status.status ?? '';
  const open =
    status === 'Pending' ||
    status === 'RequireManualIntervention' ||
    (status === 'Processing' && isReturningToWallet(w));
  if (!open) return false;
  return legsOf(w).every(l => {
    if (l.lateSettlementOpen === true || l.postSettlementFailure) return false;
    if (l.manualClaimed === true && l.status === 'Failed') return false;
    if (l.status === 'Processing' || l.status === 'Completed') return false;
    // a started attempt zinc has not proven dead may still move money (retired legs and proven failures are fine)
    if (hasStarted(l) && !l.definitivelyFailed && !RETIRED_LEG_STATUSES.has(l.status)) return false;
    return true;
  });
}

/**
 * Re-judge a withdrawal's approval lock from freshly GET-ed data (after Re-sync
 * or a leg repair). Only a validated fresh read can move it, exactly like the
 * manual "Refresh status" button.
 */
export const reevaluatePiecesApproval = (id: string, load: () => Promise<unknown>) =>
  new ApprovalSafety<WithdrawalRes>(id, undefined, piecesApprovalPolicy).refresh(load);

/**
 * Customer PayNow details editor: a parked withdrawal whose card leg moved to PayNow
 * with no details yet (paynow_details_required), or a Pending withdrawal that still
 * has a live PayNow leg (the contract lets the customer correct the details until it is approved).
 */
export function needsPayNowDetailsForm(w: Pick<WithdrawalRes, 'principal' | 'legs'>, admin: boolean): boolean {
  if (!isPiecesFlow(w.principal)) return false;
  const status = w.principal.status.status;
  const payNow = (w.legs ?? []).filter(l => l.rail === 'PayNow' && !l.absorbedByFee);
  // v1.11: the details are frozen once ANY PayNow leg has a transfer created (a persisted attempt counts), whatever the status
  if (payNow.some(l => l.payout != null || ['Processing', 'Completed', 'Failed'].includes(l.status))) return false;
  if (status === 'RequireManualIntervention') return w.principal.manualReason === 'paynow_details_required';
  if (status !== 'Pending') return false;
  return payNow.some(l => l.status === 'Pending');
}

// ---------------------------------------------------------------------------
// Views (customer redaction by construction)
// ---------------------------------------------------------------------------

export interface LegDiagnostics {
  gatewayStatus: string | null;
  transferId: string | null;
  confirmationNumber: string | null;
  lastError: string | null;
  refundLastError: string | null;
  refundGatewayStatus: string | null;
  airwallexRefundId: string | null;
  acquirerReferenceNumber: string | null;
}

export interface LegView {
  id: string;
  rail: 'Card' | 'PayNow';
  /** "Visa •••• 4242" for card legs; null for PayNow */
  cardLabel: string | null;
  absorbedByFee: boolean;
  gross: number;
  fee: number;
  net: number;
  statusKey: string;
  completed: boolean;
  /** an admin paid this leg outside Airwallex: how, and (admin callers only) who */
  handPaid: boolean;
  handPaidVia: string | null;
  handPaidBy: string | null;
  /** an admin holds this part to pay it by hand (customers never see who): the id and since when */
  handHeld: boolean;
  handHeldBy: string | null;
  handHeldAt: string | null;
  /** v2.0: the card refund failed and the money went back to the customer's wallet */
  returnedToWallet: boolean;
  completedAt: string | null;
  refund: RefundProgress | null;
  payout: PayoutStage | null;
  slices: { lotId: string; amount: number; source: string; pieceCreatedAt: string; topUpAmount?: number | null }[];
  /** Only ever set for admins. Customers get null, not an empty object. */
  diagnostics: LegDiagnostics | null;
}

const PAID = new Set(['PAID', 'SETTLED']);
const FAILED = new Set(['FAILED', 'CANCELLED', 'CANCELED', 'REJECTED', 'RETURNED', 'DECLINED', 'EXPIRED']);

/** Where a PayNow leg's transfer is, in plain stages (same vocabulary as the legacy PayoutStatus). */
export function legPayoutStage(
  leg: Pick<WithdrawalLegRes, 'rail' | 'status' | 'payout' | 'definitivelyFailed' | 'absorbedByFee'>,
): PayoutStage {
  if (leg.rail !== 'PayNow' || leg.absorbedByFee) return 'none';
  const p: Partial<WithdrawalPayoutRes> | null | undefined = leg.payout;
  if (p?.postSettlementFailure === true) return 'failed';
  if (leg.status === 'Completed') return 'paid';
  if (leg.status === 'Failed') return leg.definitivelyFailed && p?.definitivelyFailed ? 'failed' : 'unknown';
  const gateway = (p?.gatewayStatus ?? '').trim().toUpperCase();
  if (FAILED.has(gateway)) return 'failed';
  if (PAID.has(gateway)) return 'paid';
  if (gateway === 'IN_APPROVAL') return 'awaitingApproval';
  return leg.status === 'Processing' ? 'sending' : 'none';
}

export function legView(leg: WithdrawalLegRes, opts: { admin: boolean; now?: Date }): LegView {
  const refund = leg.rail === 'Card' && leg.refund ? refundProgress(leg.refund as WithdrawalRefundRes, opts.now) : null;
  const view: LegView = {
    id: leg.id,
    rail: leg.rail,
    cardLabel: leg.rail === 'Card' ? cardLabel(leg.card) : null,
    absorbedByFee: leg.absorbedByFee,
    gross: leg.gross,
    fee: leg.fee,
    net: leg.net,
    statusKey:
      leg.status === 'Completed' && leg.handPaidVia
        ? 'withdrawals.pieces.legStatus.PaidByHand'
        : `withdrawals.pieces.legStatus.${leg.status}`,
    completed: leg.status === 'Completed',
    handPaid: leg.status === 'Completed' && !!leg.handPaidVia,
    handPaidVia: leg.status === 'Completed' ? (leg.handPaidVia ?? null) : null,
    handPaidBy: leg.status === 'Completed' && leg.handPaidVia ? (leg.handPaidBy ?? null) : null,
    // who is holding a part is staff business: customers never see it
    handHeld: opts.admin && leg.handHeld === true,
    handHeldBy: opts.admin && leg.handHeld === true ? (leg.handHeldBy ?? null) : null,
    handHeldAt: opts.admin && leg.handHeld === true ? (leg.handHeldAt ?? null) : null,
    returnedToWallet: leg.status === 'ReturnedToWallet',
    completedAt: leg.completedAt ?? null,
    refund,
    payout: leg.rail === 'PayNow' ? legPayoutStage(leg) : null,
    slices: (leg.slices ?? []).map(s => ({
      lotId: s.lotId,
      amount: s.amount,
      source: s.source,
      pieceCreatedAt: s.pieceCreatedAt,
      ...(typeof s.topUpAmount === 'number' ? { topUpAmount: s.topUpAmount } : {}),
    })),
    diagnostics: null,
  };
  if (opts.admin) {
    view.diagnostics = {
      gatewayStatus: leg.payout?.gatewayStatus ?? null,
      transferId: leg.payout?.transferId ?? null,
      confirmationNumber: leg.payout?.confirmationNumber ?? null,
      lastError: leg.payout?.lastError?.trim() || null,
      refundLastError: leg.refund?.lastError?.trim() || null,
      refundGatewayStatus: leg.refund?.gatewayStatus ?? null,
      airwallexRefundId: leg.refund?.airwallexRefundId ?? null,
      acquirerReferenceNumber: leg.refund?.acquirerReferenceNumber ?? null,
    };
  }
  return view;
}

/**
 * The signed receipt PDF of one PayNow leg, only once that leg is paid and not
 * later rejected. After a failover a withdrawal can have several PayNow legs,
 * each with its own receipt on `leg.receipt` (contract v1.3). For a Pieces
 * withdrawal `principal.payoutReceipt` is always null and is never read.
 */
export function legReceiptUrl(_w: Pick<WithdrawalRes, 'principal' | 'legs'>, leg: WithdrawalLegRes): string | null {
  if (leg.status !== 'Completed') return null;
  // a part paid by hand has its own uploaded receipt, on either rail
  if (leg.rail !== 'PayNow' && !leg.handPaidVia) return null;
  return payoutReceiptUrl({ payoutReceipt: leg.receipt ?? null, payout: leg.payout });
}

export interface PiecesWithdrawalView {
  legs: LegView[];
  /** admin only: syncedAt/verified/syncDiff; customers get null */
  sync: {
    syncedAt: string | null;
    verified: boolean | null;
    diff: { lotId: string; field: string; before: number; after: number }[];
  } | null;
  manualReason: string | null;
}

export function piecesWithdrawalView(w: WithdrawalRes, opts: { admin: boolean; now?: Date }): PiecesWithdrawalView {
  return {
    legs: legsOf(w).map(l => legView(l, opts)),
    sync: opts.admin
      ? {
          syncedAt: w.principal.syncedAt ?? null,
          verified: w.principal.verified ?? null,
          diff: (w.principal.syncDiff ?? []).map(d => ({ ...d })),
        }
      : null,
    manualReason: w.principal.manualReason ?? null,
  };
}

export interface ExpectedLeg {
  legId: string;
  status: string;
  gross: number;
  net: number;
  /** PayNow legs: the beneficiary shown for THIS leg */
  payNow?: { fullName: string; phone: string };
}

/** What the admin reviewed: exactly the executable legs, each PayNow leg with the beneficiary shown for it. */
export function expectedLegsFor(w: WithdrawalRes): ExpectedLeg[] {
  return executableLegs(w).map(x => {
    const b = x.rail === 'PayNow' ? legBeneficiary(x) : null;
    return { legId: x.id, status: x.status, gross: x.gross, net: x.net, ...(b ? { payNow: b } : {}) };
  });
}

/** A signature of the reviewed legs (amounts AND beneficiaries): if it changes, the confirmation must be reviewed again. */
export const legsSignature = (w: WithdrawalRes): string =>
  expectedLegsFor(w)
    .map(
      x =>
        `${x.legId}:${x.status}:${Math.round(x.gross * 100)}:${Math.round(x.net * 100)}:${x.payNow?.fullName ?? ''}#${x.payNow?.phone ?? ''}`,
    )
    .join('|');
