// Pure helpers for the ADMIN withdrawals list rows: the leg lines, the phone mask and the relative age. (The deadline, the money and the sort order come from zinc: admin-list.ts.)
// Nothing here decides whether anything may be paid: the gates stay in pieces/legs.ts and approval.ts.
import type {
  CardRefundPreviewFragmentRes,
  CardRefundPreviewRes,
  WithdrawalPrincipalRes,
  WithdrawalRefundRes,
  WithdrawalRes,
} from '$lib/api/core/data-contracts';
import { isPiecesFlow } from './approval';
import { cardLabel } from './pieces/badges';
import { legBeneficiary, legView, legsOf } from './pieces/legs';
import { legTone, type Tone } from './pieces/admin-panel';
import { shortenId, isCardRefund } from './withdrawal';

const time = (v: string | null | undefined): number => {
  const t = v ? Date.parse(v) : NaN;
  return Number.isFinite(t) ? t : NaN;
};

const isPending = (p: Pick<WithdrawalPrincipalRes, 'status'>) => p.status?.status === 'Pending';

/** "+65 9123 4567" / "91234567" / "9123-4567" -> "•••• 4567". Only the last 4 digits ever leave this function. */
export function maskPhone(phone: string | null | undefined): string {
  const digits = (phone ?? '').replace(/\D/g, '');
  if (digits.length === 0) return '';
  return digits.length < 4 ? '••••' : `•••• ${digits.slice(-4)}`;
}

export type RelativeAge = { unit: 'justNow' } | { unit: 'minutes' | 'hours' | 'days'; value: number };

/** "just now" under a minute, then whole minutes (< 1 h), hours (< 48 h), days. A future instant counts as "just now". */
export function relativeAge(iso: string | null | undefined, now: Date): RelativeAge | null {
  const t = time(iso);
  if (!Number.isFinite(t)) return null;
  const s = Math.max(0, Math.floor((now.getTime() - t) / 1000));
  if (s < 60) return { unit: 'justNow' };
  if (s < 3600) return { unit: 'minutes', value: Math.floor(s / 60) };
  if (s < 48 * 3600) return { unit: 'hours', value: Math.floor(s / 3600) };
  return { unit: 'days', value: Math.floor(s / 86400) };
}

export interface ListLine {
  id: string;
  rail: 'Card' | 'PayNow';
  /** "Visa •••• 4242"; null when the card is not known */
  cardLabel: string | null;
  /** PayNow: the payee's name and the phone with only its last 4 digits */
  payee: string | null;
  phoneMasked: string | null;
  /** what the line moves: the leg's net (what reaches the customer) */
  amount: number;
  gross: number | null;
  fee: number | null;
  absorbedByFee: boolean;
  /** i18n key of the leg's status; null for lines that have none (planned refunds) */
  statusKey: string | null;
  tone: Tone | null;
  /** the top-ups the money comes from (the existing LegSources renders them) */
  slices: { lotId: string; amount: number; source: string; pieceCreatedAt: string; topUpAmount?: number | null }[];
  /** old-style planned refund: the top-up date of the payment it refunds */
  topUpAt: string | null;
  /** old-style refund already made: the gateway-side status */
  refundStatus: string | null;
  /** short reference of the payment */
  paymentRef: string | null;
  /** old-style planned refund on a payment that is not a card payment (it cannot go back to a card) */
  notCard: boolean;
  /** pay by hand: an admin paid this leg outside Airwallex ("paynow" | "bank" | "card_manual_refund"), who, and when */
  handPaidVia: string | null;
  handPaidBy: string | null;
  handPaidAt: string | null;
  /** pay by hand: an admin holds this part to pay it, who and since when (the list shows it, flagged after a day) */
  handHeld: boolean;
  handHeldBy: string | null;
  handHeldAt: string | null;
}

const blank = (): Omit<ListLine, 'id' | 'rail' | 'amount'> => ({
  cardLabel: null,
  payee: null,
  phoneMasked: null,
  gross: null,
  fee: null,
  absorbedByFee: false,
  statusKey: null,
  tone: null,
  slices: [],
  topUpAt: null,
  refundStatus: null,
  paymentRef: null,
  notCard: false,
  handPaidVia: null,
  handPaidBy: null,
  handPaidAt: null,
  handHeld: false,
  handHeldBy: null,
  handHeldAt: null,
});

/** Every leg of a new-style withdrawal as one line (card: brand/last4 + top-up; PayNow: payee + masked phone). */
export function piecesLines(w: Pick<WithdrawalRes, 'principal' | 'legs'>): ListLine[] {
  return legsOf(w).map(leg => {
    const v = legView(leg, { admin: true });
    const who = leg.rail === 'PayNow' ? legBeneficiary(leg) : null;
    return {
      ...blank(),
      id: leg.id,
      rail: leg.rail,
      cardLabel: leg.rail === 'Card' ? v.cardLabel || null : null,
      payee: who?.fullName ?? null,
      phoneMasked: who ? maskPhone(who.phone) || null : null,
      amount: v.net,
      gross: v.gross,
      fee: v.fee,
      absorbedByFee: v.absorbedByFee,
      statusKey: v.statusKey,
      tone: legTone(leg.status),
      slices: v.slices,
      handPaidVia: v.handPaid ? v.handPaidVia : null,
      handPaidBy: v.handPaid ? v.handPaidBy : null,
      handPaidAt: v.handPaid ? v.completedAt : null,
      handHeld: v.handHeld && !v.handPaid,
      handHeldBy: v.handHeld && !v.handPaid ? v.handHeldBy : null,
      handHeldAt: v.handHeld && !v.handPaid ? v.handHeldAt : null,
    };
  });
}

const fragmentLabel = (f: CardRefundPreviewFragmentRes): string | null => {
  const label = cardLabel(f.card ? { brand: f.card.brand ?? '', last4: f.card.last4 ?? '' } : null);
  const via = f.via === 'googlepay' ? 'Google Pay' : f.via === 'applepay' ? 'Apple Pay' : '';
  return [label, via && !f.card?.last4 ? via : ''].filter(Boolean).join(' · ') || null;
};

/**
 * Old-style withdrawal as lines: a Pending back-to-card one shows the refunds Approve WOULD start (from the preview),
 * a card refund that was already started shows the refunds zinc made, a PayNow one shows its payee and masked phone.
 */
export function legacyLines(
  w: Pick<WithdrawalRes, 'principal' | 'refunds'>,
  preview: CardRefundPreviewRes | null,
): ListLine[] {
  const p = w.principal;
  if (!isCardRefund(p.record)) {
    const phone = p.record.payNowNumber ?? p.payNowPhone ?? null;
    return [
      {
        ...blank(),
        id: p.id,
        rail: 'PayNow',
        payee: (p.payeeName ?? p.payNowFullName ?? '').trim() || null,
        phoneMasked: maskPhone(phone) || null,
        amount: p.record.amount,
      },
    ];
  }
  const refunds: WithdrawalRefundRes[] = w.refunds ?? [];
  if (refunds.length > 0)
    return refunds.map(r => ({
      ...blank(),
      id: r.paymentIntentId,
      rail: 'Card' as const,
      amount: r.amount,
      refundStatus: r.status,
      paymentRef: shortenId(r.paymentIntentId),
    }));
  if (isPending(p) && preview)
    return preview.fragments.map(f => ({
      ...blank(),
      id: f.paymentId,
      rail: 'Card' as const,
      cardLabel: fragmentLabel(f),
      amount: f.amount,
      topUpAt: f.topUpAt,
      paymentRef: f.paymentRef || null,
      notCard: f.source != null && f.source !== 'card',
    }));
  return [];
}
