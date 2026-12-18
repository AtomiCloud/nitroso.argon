import type { PayNowReason, PieceCardRes } from '$lib/api/core/data-contracts';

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

/** The card label, or the i18n key to use when the card details are unavailable (null brand and last4). */
export const CARD_UNKNOWN_KEY = 'withdrawals.pieces.cardUnknown';
