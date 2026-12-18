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
  if (typeof leg.definitivelyFailed !== 'boolean') return false;
  if (leg.railChanged != null && typeof leg.railChanged !== 'boolean') return false;
  if (!finite(leg.gross) || !finite(leg.fee) || !finite(leg.net)) return false;
  if (!Array.isArray(leg.slices)) return false;
  if (leg.refund != null && !validRefund(leg.refund)) return false;
  if (leg.payout != null && !payoutIsValid(leg.payout)) return false;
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
  if (principal.verified != null && typeof principal.verified !== 'boolean') return null;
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
  | 'inFlight'
  | 'needsLegResolution'
  | 'railChanged'
  | 'postSettlement'
  | 'unverified'
  | 'noDetails';

export type ApproveGate = { allowed: true; reason: null } | { allowed: false; reason: ApproveBlockReason };

const blocked = (reason: ApproveBlockReason): ApproveGate => ({ allowed: false, reason });

/**
 * Is it provably safe to press Approve? Evidence first (no refund/payout may
 * have started — a PayNow payout only when Airwallex definitively failed it),
 * then verification: every leg that will execute must be verified (the admin
 * re-syncs to fix that). Ignores the ambiguous-response lock; see
 * {@link piecesApprovalPolicy} / ApprovalSafety for that.
 */
export function piecesApproveGate(w: WithdrawalRes): ApproveGate {
  if (!parsePiecesWithdrawal(w)) return blocked('invalid');
  if (w.principal.status.status !== 'Pending') return blocked('status');
  const legs = legsOf(w).filter(l => !l.absorbedByFee);
  if (legs.length === 0) return blocked('noLegs');
  for (const leg of legs) {
    if (leg.payout?.postSettlementFailure === true) return blocked('postSettlement');
    if (leg.definitivelyFailed && leg.rail === 'Card') return blocked('needsLegResolution');
    // the card can no longer take this refund: the admin switches it to PayNow first
    if (leg.rail === 'Card' && leg.railChanged === true) return blocked('railChanged');
    if (leg.rail === 'Card') {
      if (leg.status !== 'Pending' || leg.refund != null) return blocked('inFlight');
    } else {
      const retriable = leg.payout?.definitivelyFailed === true;
      if (leg.payout != null && !retriable) return blocked('inFlight');
      if (leg.status !== 'Pending' && !(retriable && leg.status === 'Failed')) return blocked('inFlight');
    }
  }
  if (w.principal.verified === false || legs.some(l => !l.verified)) return blocked('unverified');
  if (legs.some(l => l.rail === 'PayNow') && !(w.principal.payNowPhone ?? '').trim()) return blocked('noDetails');
  return { allowed: true, reason: null };
}

export const piecesApprovalPolicy: ApprovalPolicy<WithdrawalRes> = {
  parse: parsePiecesWithdrawal,
  canApprove: w => piecesApproveGate(w).allowed,
  idOf: w => w.principal.id,
};

/** Approve button state: lock state first, then the evidence/verification gate. */
export function piecesApproveAvailability(
  w: WithdrawalRes,
  state: ApprovalState,
): ApproveGate | { allowed: false; reason: 'locked' } {
  if (state !== 'ready') return { allowed: false, reason: 'locked' };
  return piecesApproveGate(w);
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
  return legsOf(w).every(
    l => l.refund == null && l.payout == null && (l.status === 'Pending' || l.status === 'Skipped'),
  );
}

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
