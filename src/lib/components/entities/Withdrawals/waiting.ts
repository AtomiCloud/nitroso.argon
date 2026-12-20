import type { WithdrawalLegRes, WithdrawalRefundRes, WithdrawalRes } from '$lib/api/core/data-contracts';
import { isPiecesFlow } from './approval';

import { payoutStage, type PayoutStage } from './payout';
import { legPayoutStage } from './pieces/legs';
import type { WithdrawalPayoutRes } from '$lib/api/core/data-contracts';
import { CARD_REFUND_MAX_DAYS, PAYNOW_CALM_AFTER_MINUTES, DAY_MS } from './waiting-window';
export * from './waiting-window';

export type WaitingPhase = 'sent' | 'preparing' | 'awaitingApproval';

/** Only known sending gateway states with a transfer are delivery waits. */
function payNowPhase(payout: WithdrawalPayoutRes | null | undefined, stage: PayoutStage): WaitingPhase | null {
  if (stage === 'awaitingApproval') return 'awaitingApproval';
  if (stage !== 'sending') return null;
  const gateway = (payout?.gatewayStatus ?? '').trim().toUpperCase();
  const transfer = payout?.transferId?.trim() || payout?.confirmationNumber?.trim();
  return transfer && ['PROCESSING', 'SENT', 'DISPATCHED'].includes(gateway) ? 'sent' : 'preparing';
}

export interface WaitingState {
  id: string;
  rail: 'card' | 'paynow';
  phase: WaitingPhase;
  sentAt: string | null;
  expectedBy: string | null;
  spinning: boolean;
  overdue: boolean;
}

/** Gateway evidence of sending; creating a local refund row proves nothing about delivery. */
export function refundWasSent(r: WithdrawalRefundRes | null | undefined): boolean {
  if (!r) return false;
  return (
    !!r.airwallexRefundId?.trim() ||
    r.status === 'Settled' ||
    !!r.acquirerReferenceNumber?.trim() ||
    ['RECEIVED', 'ACCEPTED', 'SETTLED'].includes((r.gatewayStatus ?? '').trim().toUpperCase())
  );
}

export function refundWaiting(
  r: WithdrawalRefundRes | null | undefined,
  now = Date.now(),
  id = '',
): WaitingState | null {
  if (!r || r.status !== 'Created' || !refundWasSent(r) || r.gatewayStatus?.toUpperCase() === 'FAILED') return null;
  const at = Date.parse(r.createdAt);
  const valid = Number.isFinite(at) && at <= now;
  return {
    id,
    rail: 'card',
    phase: 'sent',
    sentAt: valid ? r.createdAt : null,
    expectedBy: valid ? new Date(at + CARD_REFUND_MAX_DAYS * DAY_MS).toISOString() : null,
    spinning: false,
    overdue: valid && now - at > CARD_REFUND_MAX_DAYS * DAY_MS,
  };
}

export function payNowWaiting(id: string, now: number, observedAt: number, phase: WaitingPhase = 'sent'): WaitingState {
  // Zinc does not expose Payout.RequestedAt. Neither gatewayCheckedAt (latest
  // read) nor principal.createAt (withdrawal request) proves when it was sent.
  // Conservatively age time observed here, without inventing a Sent on date.
  const overdue = phase === 'sent' && now - observedAt >= PAYNOW_CALM_AFTER_MINUTES * 60_000;
  return { id, rail: 'paynow', phase, sentAt: null, expectedBy: null, spinning: phase === 'sent' && !overdue, overdue };
}

export function legWaiting(leg: WithdrawalLegRes, now = Date.now(), observedAt = now): WaitingState | null {
  if (
    leg.status !== 'Processing' ||
    leg.absorbedByFee ||
    leg.definitivelyFailed ||
    leg.postSettlementFailure ||
    leg.payout?.postSettlementFailure ||
    leg.payout?.definitivelyFailed
  )
    return null;
  if (leg.rail === 'Card') return refundWaiting(leg.refund, now, leg.id);
  const phase = payNowPhase(leg.payout, legPayoutStage(leg));
  return phase ? payNowWaiting(leg.id, now, observedAt, phase) : null;
}

export function withdrawalWaiting(
  w: Pick<WithdrawalRes, 'principal'> & Partial<Pick<WithdrawalRes, 'legs' | 'refunds'>>,
  now = Date.now(),
  observedAt = now,
): WaitingState[] {
  if (!['Processing', 'RequireManualIntervention'].includes(w.principal.status.status ?? '')) return [];
  if (isPiecesFlow(w.principal)) return (w.legs ?? []).flatMap(l => legWaiting(l, now, observedAt) ?? []);
  if (w.principal.record.method === 'CardRefund')
    return (w.refunds ?? []).flatMap((r, i) => refundWaiting(r, now, String(i)) ?? []);
  const phase = payNowPhase(w.principal.payout, payoutStage(w.principal));
  return phase ? [payNowWaiting(w.principal.id, now, observedAt, phase)] : [];
}

export type WaitingObservations = Map<string, { attempt: string; at: number }>;

/** Page-local observation, reset when a leg leaves Processing or starts a new attempt. */
export function createWaitingObserver(firstSeen: WaitingObservations = new Map()) {
  let previous = new Set<string>();
  return (
    w: Pick<WithdrawalRes, 'principal'> & Partial<Pick<WithdrawalRes, 'legs' | 'refunds'>>,
    now = Date.now(),
  ): WaitingState[] => {
    const waits = withdrawalWaiting(w, now);
    const keyOf = (id: string) => `${w.principal.id}:${id}`;
    const active = new Set(waits.map(wait => keyOf(wait.id)));
    // A per-leg component only retires its own observations, never its siblings'.
    for (const key of previous) if (!active.has(key)) firstSeen.delete(key);
    previous = active;
    return waits.map(wait => {
      if (wait.rail !== 'paynow') return wait;
      if (wait.phase !== 'sent') {
        firstSeen.delete(keyOf(wait.id));
        return wait;
      }
      const payout = isPiecesFlow(w.principal) ? w.legs?.find(l => l.id === wait.id)?.payout : w.principal.payout;
      const attempt = `${payout?.attempt ?? 0}:${payout?.transferId ?? payout?.confirmationNumber ?? ''}`;
      const key = keyOf(wait.id);
      let seen = firstSeen.get(key);
      if (!seen || seen.attempt !== attempt) {
        seen = { attempt, at: now };
        firstSeen.set(key, seen);
      }
      return payNowWaiting(wait.id, now, seen.at);
    });
  };
}
