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

const object = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);
const LEG_STATUSES = ['Pending', 'Processing', 'Completed', 'Failed', 'SwitchedToPayNow', 'Cancelled', 'Skipped'];
const RETIRED_LEG_STATUSES = new Set(['SwitchedToPayNow', 'Cancelled', 'Skipped']);
const TERMINAL_WITHDRAWAL = new Set(['Completed', 'Cancel', 'Rejected']);

export const isPiecesWithdrawal = (w: { principal: { flow?: unknown } } | null | undefined): boolean =>
  isPiecesFlow(w?.principal);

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

function validLeg(leg: unknown): leg is WithdrawalLegRes {
  if (!object(leg)) return false;
  if (typeof leg.id !== 'string' || !leg.id) return false;
  if (leg.rail !== 'Card' && leg.rail !== 'PayNow') return false;
  if (typeof leg.status !== 'string' || !LEG_STATUSES.includes(leg.status)) return false;
  if (typeof leg.absorbedByFee !== 'boolean' || typeof leg.verified !== 'boolean') return false;
  // the safety fields must be PRESENT: an omitted refund/payout/flag is not evidence that nothing happened
  if (typeof leg.definitivelyFailed !== 'boolean' || typeof leg.railChanged !== 'boolean') return false;
  if (!('refund' in leg) || !('payout' in leg)) return false;
  if (!finite(leg.gross) || !finite(leg.fee) || !finite(leg.net)) return false;
  if (!Array.isArray(leg.slices)) return false;
  if (leg.refund != null && !validRefund(leg.refund)) return false;
  if (leg.payout != null && !payoutIsValid(leg.payout)) return false;
  // a card leg only ever has a refund, a PayNow leg only a payout
  if (leg.rail === 'Card' && leg.payout != null) return false;
  if (leg.rail === 'PayNow' && leg.refund != null) return false;
  if (leg.definitivelyFailed) {
    // "definitively failed" must agree with the rest of the leg's own evidence
    if (leg.status !== 'Failed') return false;
    if (leg.rail === 'Card' && (leg.refund as { status?: string } | null)?.status === 'Settled') return false;
    if (leg.rail === 'PayNow') {
      const p = leg.payout as { definitivelyFailed?: boolean; postSettlementFailure?: boolean } | null;
      if (!p || p.definitivelyFailed !== true || p.postSettlementFailure === true) return false;
    }
  }
  return true;
}

/**
 * Validate a full Pieces withdrawal payload (principal + legs). Anything partial
 * is refused, so a truncated response can never prove another payment is safe.
 */
export function parsePiecesWithdrawal(value: unknown): WithdrawalRes | null {
  if (!object(value)) return null;
  const principal = parseWithdrawalPrincipal(value.principal);
  if (!principal || !isPiecesFlow(principal)) return null;
  if (!Array.isArray(value.legs) || !value.legs.every(validLeg)) return null;
  if (new Set(value.legs.map(l => (l as { id: string }).id)).size !== value.legs.length) return null;
  if (typeof principal.verified !== 'boolean') return null;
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
  | 'railChanged'
  | 'postSettlement'
  | 'unverified'
  | 'noDetails';

export type ApproveGate = { allowed: true; reason: null } | { allowed: false; reason: ApproveBlockReason };

const blocked = (reason: ApproveBlockReason): ApproveGate => ({ allowed: false, reason });

const APPROVABLE_STATUSES = new Set(['Pending', 'Processing', 'RequireManualIntervention']);

/**
 * Is this leg one Approve would execute? Nothing may have started for it: a
 * card leg has no refund yet; a PayNow leg has no payout, or its payout was
 * DEFINITIVELY failed by Airwallex (a safe retry; never after a post-settlement
 * failure). Absence of evidence is not enough on its own: the parser has
 * already required the evidence fields to be present.
 */
export function isExecutableLeg(leg: WithdrawalLegRes): boolean {
  if (leg.absorbedByFee || RETIRED_LEG_STATUSES.has(leg.status)) return false;
  if (leg.rail === 'Card') return leg.status === 'Pending' && leg.refund == null && !leg.definitivelyFailed;
  const retriable = leg.payout?.definitivelyFailed === true && leg.payout?.postSettlementFailure !== true;
  if (leg.payout != null) return retriable && (leg.status === 'Pending' || leg.status === 'Failed');
  return leg.status === 'Pending';
}

/** The legs a press of Approve would pay (contract v1.5: only the still-Pending ones). */
export const executableLegs = (w: WithdrawalRes): WithdrawalLegRes[] => legsOf(w).filter(isExecutableLeg);

/**
 * Is it provably safe to press Approve? (contract v1.5)
 *  - A Pending withdrawal: every live leg must still be untouched (393's rule).
 *  - A Processing / RequireManualIntervention one: only the leg(s) still Pending
 *    are paid (e.g. the new PayNow leg after a failover). Legs already in
 *    flight, done or retired only block themselves: their slices are disjoint.
 * Always: a post-settlement failure anywhere stops one-click payments (finance
 * reconciles by hand), a Pending card leg whose rail changed must be switched
 * first, and every leg that will execute must be verified. Ignores the
 * ambiguous-response lock; see {@link piecesApprovalPolicy}.
 */
export function piecesApproveGate(w: WithdrawalRes): ApproveGate {
  if (!parsePiecesWithdrawal(w)) return blocked('invalid');
  const status = w.principal.status.status ?? '';
  if (!APPROVABLE_STATUSES.has(status)) return blocked('status');
  const live = legsOf(w).filter(l => !l.absorbedByFee && !RETIRED_LEG_STATUSES.has(l.status));
  if (live.length === 0) return blocked('noLegs');
  if (legsOf(w).some(l => l.payout?.postSettlementFailure === true)) return blocked('postSettlement');
  // a Pending card leg that can no longer use the card: switch it first
  if (live.some(l => l.rail === 'Card' && l.railChanged === true && isExecutableLeg(l))) return blocked('railChanged');
  const exec = live.filter(isExecutableLeg);
  if (status === 'Pending') {
    // nothing may have started: a failed card leg needs resolving, anything else in flight blocks
    if (live.some(l => l.rail === 'Card' && l.definitivelyFailed)) return blocked('needsLegResolution');
    if (exec.length !== live.length) return blocked('inFlight');
  } else if (exec.length === 0) {
    return blocked('nothingToPay');
  }
  if (w.principal.verified === false || exec.some(l => !l.verified)) return blocked('unverified');
  if (exec.some(l => l.rail === 'PayNow') && !(w.principal.payNowPhone ?? '').trim()) return blocked('noDetails');
  return { allowed: true, reason: null };
}

export const piecesApprovalPolicy: ApprovalPolicy<WithdrawalRes> = {
  parse: parsePiecesWithdrawal,
  canApprove: w => piecesApproveGate(w).allowed,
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

export type LegAction = 'switchToPayNow' | 'markPaid';
export type LegActionBlockReason =
  'invalid' | 'terminal' | 'notFailed' | 'wrongRail' | 'postSettlement' | 'locked' | 'unverified';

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
): LegActionGate {
  const no = (reason: LegActionBlockReason): LegActionGate => ({ allowed: false, reason });
  if (!parsePiecesWithdrawal(w)) return no('invalid');
  const leg = legsOf(w).find(l => l.id === legId);
  if (!leg) return no('invalid');
  if (TERMINAL_WITHDRAWAL.has(w.principal.status.status ?? '')) return no('terminal');
  if (state === 'submitting' || state === 'refreshing' || state === 'unknown' || legLocked) return no('locked');
  if (leg.payout?.postSettlementFailure === true) return no('postSettlement');
  if (action === 'switchToPayNow' && leg.rail !== 'Card') return no('wrongRail');
  // a Pending card leg whose rail changed may be switched (never marked paid: nothing was attempted)
  const railChangedPending =
    action === 'switchToPayNow' &&
    leg.rail === 'Card' &&
    leg.status === 'Pending' &&
    leg.railChanged === true &&
    leg.refund == null;
  if (!railChangedPending && (leg.definitivelyFailed !== true || leg.status !== 'Failed')) return no('notFailed');
  if (leg.rail === 'PayNow' && leg.payout?.definitivelyFailed !== true) return no('notFailed');
  return { allowed: true, reason: null };
}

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
  const legs = legsOf(w);
  return (
    legs.length > 0 &&
    legs.every(l => l.refund == null && l.payout == null && (l.status === 'Pending' || l.status === 'Skipped'))
  );
}

/**
 * Re-judge a withdrawal's approval lock from freshly GET-ed data (after Re-sync
 * or a leg repair). Only a validated fresh read can move it, exactly like the
 * manual "Refresh status" button.
 */
export const reevaluatePiecesApproval = (id: string, load: () => Promise<unknown>) =>
  new ApprovalSafety<WithdrawalRes>(id, undefined, piecesApprovalPolicy).refresh(load);

/** Customer RMI form: a card leg moved to PayNow and no details exist yet. */
export function needsPayNowDetailsForm(w: Pick<WithdrawalRes, 'principal'>, admin: boolean): boolean {
  return (
    !admin &&
    isPiecesFlow(w.principal) &&
    w.principal.status.status === 'RequireManualIntervention' &&
    w.principal.manualReason === 'paynow_details_required'
  );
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
  completedAt: string | null;
  refund: RefundProgress | null;
  payout: PayoutStage | null;
  slices: { lotId: string; amount: number; source: string; pieceCreatedAt: string }[];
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
    statusKey: `withdrawals.pieces.legStatus.${leg.status}`,
    completed: leg.status === 'Completed',
    completedAt: leg.completedAt ?? null,
    refund,
    payout: leg.rail === 'PayNow' ? legPayoutStage(leg) : null,
    slices: (leg.slices ?? []).map(s => ({
      lotId: s.lotId,
      amount: s.amount,
      source: s.source,
      pieceCreatedAt: s.pieceCreatedAt,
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
  if (leg.rail !== 'PayNow' || leg.status !== 'Completed') return null;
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
