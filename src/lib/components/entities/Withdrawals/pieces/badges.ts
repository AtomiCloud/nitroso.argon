import type { BlockedReason, PayNowReason, PieceCardRes, WithdrawalPieceRes } from '$lib/api/core/data-contracts';

const BRAND_NAMES: Record<string, string> = {
  visa: 'Visa',
  mastercard: 'Mastercard',
  amex: 'American Express',
  'american express': 'American Express',
  unionpay: 'UnionPay',
  jcb: 'JCB',
  discover: 'Discover',
  diners: 'Diners Club',
};

/** "Visa •••• 4242". Unknown brands are title-cased rather than dropped. */
export function cardLabel(card: PieceCardRes | null | undefined): string {
  if (!card) return '';
  const raw = (card.brand ?? '').trim();
  const brand = BRAND_NAMES[raw.toLowerCase()] ?? (raw ? raw.charAt(0).toUpperCase() + raw.slice(1) : '');
  const last4 = (card.last4 ?? '').trim();
  return [brand, last4 ? `•••• ${last4}` : ''].filter(Boolean).join(' ');
}

export const PAYNOW_REASONS: readonly PayNowReason[] = [
  'paynow_deposit',
  'admin_credit',
  'unknown_source',
  'too_old',
  'no_refund_room',
  'card_refund_failed',
  'card_refund_disabled',
];

/** i18n key of the plain-words reason a part goes by PayNow. Unknown reasons fall back to a generic line. */
export function payNowReasonKey(reason: string | null | undefined): string {
  return PAYNOW_REASONS.includes(reason as PayNowReason)
    ? `withdrawals.pieces.reason.${reason}`
    : 'withdrawals.pieces.reason.unknown';
}

export function blockedReasonKey(reason: string | null | undefined): string {
  const known: BlockedReason[] = ['promo', 'paynow_disabled'];
  return known.includes(reason as BlockedReason)
    ? `withdrawals.pieces.blocked.${reason}`
    : 'withdrawals.pieces.blocked.unknown';
}

export type PieceBadge =
  | { kind: 'card'; amount: number; key: string; values: { card: string } }
  | { kind: 'payNow'; amount: number; key: string; reasonKey: string }
  | { kind: 'blocked'; amount: number; key: string; reason: string };

/** One badge per part of the piece (a Card piece can be card + PayNow + blocked at once). */
export function pieceBadges(p: WithdrawalPieceRes): PieceBadge[] {
  const out: PieceBadge[] = [];
  if (p.cardAmount > 0)
    out.push({
      kind: 'card',
      amount: p.cardAmount,
      key: 'withdrawals.pieces.badge.card',
      values: { card: cardLabel(p.card) },
    });
  if (p.payNowAmount > 0)
    out.push({
      kind: 'payNow',
      amount: p.payNowAmount,
      key: 'withdrawals.pieces.badge.payNow',
      reasonKey: payNowReasonKey(p.payNowReason),
    });
  if (p.blockedAmount > 0)
    out.push({
      kind: 'blocked',
      amount: p.blockedAmount,
      key: blockedReasonKey(p.blockedReason),
      reason: p.blockedReason ?? '',
    });
  return out;
}

/** The card label, or the i18n key to use when the card details are unavailable (null brand and last4). */
export const CARD_UNKNOWN_KEY = 'withdrawals.pieces.cardUnknown';
