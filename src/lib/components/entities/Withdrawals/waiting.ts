import type { WithdrawalLegRes, WithdrawalRefundRes, WithdrawalRes } from '$lib/api/core/data-contracts';
import { isPiecesFlow } from './approval';

// Last 90 days: 120 card refunds, approve → Airwallex SETTLED: ~2d fastest,
// 4.3d median, 8.2d p90, ~10d slowest. Banks may add statement time.
// PayNow DISPATCHED 31–45 seconds after approval; stop suggesting an imminent
// arrival after 15 minutes. These are expectations, never settlement evidence.
export const CARD_REFUND_MIN_DAYS = 2;
export const CARD_REFUND_MAX_DAYS = 10;
export const PAYNOW_CALM_AFTER_MINUTES = 15;
export const DAY_MS = 86_400_000;

export interface WaitingState {
  id: string;
  rail: 'card' | 'paynow';
  sentAt: string | null;
  expectedBy: string | null;
  spinning: boolean;
  overdue: boolean;
}

export function refundWaiting(
  r: WithdrawalRefundRes | null | undefined,
  now = Date.now(),
  id = '',
): WaitingState | null {
  if (!r || r.status !== 'Created' || !r.airwallexRefundId || r.gatewayStatus?.toUpperCase() === 'FAILED') return null;
  const at = Date.parse(r.createdAt);
  const valid = Number.isFinite(at) && at <= now;
  return {
    id,
    rail: 'card',
    sentAt: valid ? r.createdAt : null,
    expectedBy: valid ? new Date(at + CARD_REFUND_MAX_DAYS * DAY_MS).toISOString() : null,
    spinning: false,
    overdue: valid && now - at > CARD_REFUND_MAX_DAYS * DAY_MS,
  };
}

export function payNowWaiting(id: string, now: number, observedAt: number): WaitingState {
  // Zinc does not expose Payout.RequestedAt. Neither gatewayCheckedAt (latest
  // read) nor principal.createAt (withdrawal request) proves when it was sent.
  // Conservatively age time observed here, without inventing a Sent on date.
  const overdue = now - observedAt >= PAYNOW_CALM_AFTER_MINUTES * 60_000;
  return { id, rail: 'paynow', sentAt: null, expectedBy: null, spinning: !overdue, overdue };
}

export function legWaiting(leg: WithdrawalLegRes, now = Date.now(), observedAt = now): WaitingState | null {
  if (
    leg.status !== 'Processing' ||
    leg.absorbedByFee ||
    leg.definitivelyFailed ||
    leg.postSettlementFailure ||
    leg.payout?.postSettlementFailure ||
    leg.payout?.definitivelyFailed ||
    ['FAILED', 'CANCELLED', 'REJECTED', 'RETURNED'].includes(leg.payout?.gatewayStatus?.toUpperCase() ?? '')
  )
    return null;
  if (leg.rail === 'Card') return refundWaiting(leg.refund, now, leg.id);
  return payNowWaiting(leg.id, now, observedAt);
}

export function withdrawalWaiting(
  w: Pick<WithdrawalRes, 'principal'> & Partial<Pick<WithdrawalRes, 'legs' | 'refunds'>>,
  now = Date.now(),
  observedAt = now,
): WaitingState[] {
  if (w.principal.status.status !== 'Processing') return [];
  if (isPiecesFlow(w.principal)) return (w.legs ?? []).flatMap(l => legWaiting(l, now, observedAt) ?? []);
  if (w.principal.record.method === 'CardRefund')
    return (w.refunds ?? []).flatMap((r, i) => refundWaiting(r, now, String(i)) ?? []);
  const payout = w.principal.payout;
  if (
    payout?.postSettlementFailure ||
    payout?.definitivelyFailed ||
    ['FAILED', 'CANCELLED', 'REJECTED', 'RETURNED'].includes(payout?.gatewayStatus?.toUpperCase() ?? '')
  )
    return [];
  return [payNowWaiting(w.principal.id, now, observedAt)];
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
