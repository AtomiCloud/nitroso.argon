// Pure helpers for the ADMIN withdrawals list cards: who asked, the money, every leg, and the card-refund deadline.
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
import { legTone, withdrawalTotals, type Tone } from './pieces/admin-panel';
import { shortenId, isCardRefund } from './withdrawal';

const DAY_MS = 86_400_000;

/**
 * zinc's rule (Domain/Withdrawal/Pieces/Model.cs `PieceSettings.CardRailWindow`): a card piece stays on the card rail
 * while it is younger than CardRefundMaxAgeDays (180) - CardRefundSafetyDays (3) = 177 days, counted from the TOP-UP
 * date (the piece's CreatedAt = the slice's `pieceCreatedAt`). After that its money goes by PayNow.
 */
export const CARD_RAIL_DAYS = 177;
/** old-style card refunds: zinc `Withdrawal:RefundWindowDays` (180), counted from the payment's top-up date */
export const LEGACY_REFUND_WINDOW_DAYS = 180;
/** a deadline closer than this many days is shown in red */
export const URGENT_DAYS = 7;

export interface CardDeadline {
  /** ISO instant the card window closes */
  at: string;
  /** whole days left, rounded up (0 = closes today, negative = closed already) */
  daysLeft: number;
  /** closed, or closing in fewer than {@link URGENT_DAYS} days */
  urgent: boolean;
  closed: boolean;
}

const time = (v: string | null | undefined): number => {
  const t = v ? Date.parse(v) : NaN;
  return Number.isFinite(t) ? t : NaN;
};

/** The window that opens on the OLDEST top-up closes first. Null when there is no usable top-up date. */
export function cardDeadline(
  topUps: (string | null | undefined)[],
  windowDays: number,
  now: Date,
): CardDeadline | null {
  const times = topUps.map(time).filter(Number.isFinite);
  if (times.length === 0) return null;
  const at = Math.min(...times) + windowDays * DAY_MS;
  const remaining = at - now.getTime();
  // urgency is judged on the unrounded time left (6.5 days left is red); the rounded days are only for display
  const closed = remaining <= 0;
  return {
    at: new Date(at).toISOString(),
    daysLeft: Math.ceil(remaining / DAY_MS),
    urgent: closed || remaining < URGENT_DAYS * DAY_MS,
    closed,
  };
}

const isPending = (p: Pick<WithdrawalPrincipalRes, 'status'>) => p.status?.status === 'Pending';

/**
 * New-style (Pieces) withdrawal: the card window of the Pending card legs (those still waiting to be sent to a card).
 * A leg zinc already flags `railChanged` (no longer qualifies for the card rail) counts as closed.
 */
export function piecesCardDeadline(w: Pick<WithdrawalRes, 'principal' | 'legs'>, now: Date): CardDeadline | null {
  // the legs decide: a Processing withdrawal can still hold a Pending card leg
  const waiting = legsOf(w).filter(l => l.rail === 'Card' && l.status === 'Pending' && !l.absorbedByFee);
  if (waiting.length === 0) return null;
  const d = cardDeadline(
    waiting.flatMap(l => (l.slices ?? []).map(s => s.pieceCreatedAt)),
    CARD_RAIL_DAYS,
    now,
  );
  if (!waiting.some(l => l.railChanged === true)) return d;
  return d ? { ...d, urgent: true, closed: true } : { at: now.toISOString(), daysLeft: 0, urgent: true, closed: true };
}

/** Old-style "back to card" withdrawal still Pending: the window from the planned refunds' top-up dates (card payments only). */
export function legacyCardDeadline(
  principal: Pick<WithdrawalPrincipalRes, 'status' | 'record'>,
  preview: Pick<CardRefundPreviewRes, 'fragments'> | null,
  now: Date,
): CardDeadline | null {
  if (!isPending(principal) || !isCardRefund(principal.record) || !preview) return null;
  const cards = preview.fragments.filter(f => f.source == null || f.source === 'card');
  return cardDeadline(
    cards.map(f => f.topUpAt),
    LEGACY_REFUND_WINDOW_DAYS,
    now,
  );
}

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

/** Pending first, oldest first (the queue the owner works through); every other status after them, newest first. */
export function sortPendingFirst<T extends Pick<WithdrawalPrincipalRes, 'id' | 'status' | 'createAt'>>(rows: T[]): T[] {
  const at = (r: T) => time(r.createAt) || 0;
  return [...rows].sort((a, b) => {
    const pa = isPending(a);
    const pb = isPending(b);
    if (pa !== pb) return pa ? -1 : 1;
    return (pa ? at(a) - at(b) : at(b) - at(a)) || a.id.localeCompare(b.id);
  });
}

// ---------------------------------------------------------------------------------------------------------------------
// Money and legs
// ---------------------------------------------------------------------------------------------------------------------

export interface ListMoney {
  amount: number;
  /** null while it is not known (an old-style payout's fee is set at approval) */
  fee: number | null;
  net: number | null;
}

const cents = (n: number) => Math.round(n * 100);

/** amount / fee / net of one withdrawal: from the legs when it has them, else from the payout record. */
export function listMoney(w: Pick<WithdrawalRes, 'principal' | 'legs'>): ListMoney {
  const amount = w.principal.record.amount;
  const totals = isPiecesFlow(w.principal) ? withdrawalTotals(w as WithdrawalRes) : null;
  if (totals) return { amount: totals.requested, fee: totals.fee, net: totals.receives };
  const fee = w.principal.payout?.fee;
  if (typeof fee === 'number' && Number.isFinite(fee) && fee >= 0)
    return { amount, fee, net: (cents(amount) - cents(fee)) / 100 };
  return { amount, fee: null, net: null };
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

/** every leg / refund of the withdrawal, whichever flow it is */
export function listLines(w: WithdrawalRes, preview: CardRefundPreviewRes | null): ListLine[] {
  return isPiecesFlow(w.principal) ? piecesLines(w) : legacyLines(w, preview);
}

/** the card window warning of any flow (null when it does not apply) */
export function listDeadline(w: WithdrawalRes, preview: CardRefundPreviewRes | null, now: Date): CardDeadline | null {
  return isPiecesFlow(w.principal) ? piecesCardDeadline(w, now) : legacyCardDeadline(w.principal, preview, now);
}
