/**
 * Display helpers for the Withdraw bottom sheet (wallet redesign B). Pure: they only shape what the
 * sources listing and the quote already say. No amount, rule or request is decided here.
 */
import type {
  PieceCardRes,
  WithdrawalQuoteRes,
  WithdrawalSourceRes,
  WithdrawalSourcesRes,
} from '$lib/api/core/data-contracts';
import { formatEventDate, formatEventDateRange } from '$lib/i18n/format';
import type { SupportedLocale } from '$lib/i18n/resolve';
import { CARD_UNKNOWN_KEY, cardBrand, cardLast4 } from './badges';
import { ALL_CARDS_SOURCE, type SourceRow } from './sources';

/** Quick amounts on the withdraw keypad (dollars); "Max" is added per source. */
export const WITHDRAW_CHIPS: readonly number[] = [10, 20, 50];

/** The wallets zinc folds into one source (each payment carries its own device token and last4). */
export type WalletVia = 'googlepay' | 'applepay';
const WALLET_NAMES: Record<WalletVia, string> = { googlepay: 'Google Pay', applepay: 'Apple Pay' };

/** `via` as zinc sends it; null for a plain card, PayNow, an older zinc or a wallet argon does not know. */
export const walletVia = (v: unknown): WalletVia | null => (v === 'googlepay' || v === 'applepay' ? v : null);

export interface SourceBox extends SourceRow {
  /** card boxes: "Visa", '' when unknown */
  brand: string;
  /** card boxes: "0008", '' when unknown */
  last4: string;
  /** card boxes: earliest / latest top-up still in this source, when zinc sends them (null until it does) */
  firstTopUpAt: string | null;
  lastTopUpAt: string | null;
  /** card boxes paid through Google Pay / Apple Pay: one box for every payment, brand only */
  via: WalletVia | null;
  /** card boxes: how many top-ups hold this box's money, when zinc sends it */
  topUpCount: number | null;
  /** the "Back to card" choice (zinc #125): every card together, split per payment by zinc */
  all: boolean;
}

const dateOrNull = (v: unknown): string | null =>
  typeof v === 'string' && v !== '' && !Number.isNaN(Date.parse(v)) ? v : null;

/**
 * The rows the sheet shows, with the card's brand/last4 and (optional) top-up dates. `firstTopUpAt` /
 * `lastTopUpAt` are read only if present on the response: an older zinc without them just shows no date.
 */
export function sourceBoxes(
  rows: readonly SourceRow[],
  data: Pick<WithdrawalSourcesRes, 'sources' | 'allCards'>,
): SourceBox[] {
  return rows.map(r => {
    const all = r.key === ALL_CARDS_SOURCE && data.allCards?.key === ALL_CARDS_SOURCE;
    const s: WithdrawalSourceRes | undefined = all ? data.allCards! : data.sources.find(x => x.key === r.key);
    const card = (s?.card ?? null) as PieceCardRes | null;
    const first = r.kind === 'card' ? dateOrNull(s?.firstTopUpAt) : null;
    const last = r.kind === 'card' ? dateOrNull(s?.lastTopUpAt) : null;
    return {
      ...r,
      brand: r.kind === 'card' ? cardBrand(card) : '',
      last4: r.kind === 'card' ? cardLast4(card) : '',
      firstTopUpAt: first ?? last,
      lastTopUpAt: last ?? first,
      via: r.kind === 'card' ? walletVia(s?.via) : null,
      topUpCount:
        r.kind === 'card' && typeof s?.topUpCount === 'number' && Number.isInteger(s.topUpCount) && s.topUpCount >= 0
          ? s.topUpCount
          : null,
      all,
    };
  });
}

/** The chips for one source: S$10/20/50 (off when above what the source has) and Max = the whole source. */
export function withdrawChips(availableCents: number): { dollars: number | 'max'; cents: number; enabled: boolean }[] {
  return [
    ...WITHDRAW_CHIPS.map(d => ({ dollars: d, cents: d * 100, enabled: d * 100 <= availableCents })),
    { dollars: 'max' as const, cents: availableCents, enabled: availableCents > 0 },
  ];
}

/** The card a quote refunds to, as brand + last4 (for "Refund S$9.60 to Visa ending 0008"). */
export function quoteCard(quote: { source?: unknown } | null | undefined): { brand: string; last4: string } {
  const src = quote?.source as { card?: PieceCardRes | null } | null | undefined;
  const card = src && typeof src === 'object' ? (src.card ?? null) : null;
  return { brand: cardBrand(card), last4: cardLast4(card) };
}

/** i18n lookup, so the labels below stay pure and testable. */
export type Translate = (key: string, values?: Record<string, string | number>) => string;

/** "Visa via Google Pay" / "Visa ending 0008" / "Visa" / "PayNow": the box's name, medium weight under the amount. */
export function boxTitle(
  b: Pick<SourceBox, 'kind' | 'brand' | 'last4' | 'via'> & { all?: boolean },
  t: Translate,
): string {
  if (b.kind === 'paynow') return t('withdrawals.sheet.payNow');
  if (b.all) return t('withdrawals.sheet.backToCard');
  if (b.via) {
    const wallet = WALLET_NAMES[b.via];
    return b.brand ? t('withdrawals.sheet.cardVia', { brand: b.brand, wallet }) : wallet;
  }
  const brand = b.brand || t(CARD_UNKNOWN_KEY);
  return b.last4 ? t('withdrawals.sheet.cardName', { brand, last4: b.last4 }) : brand;
}

/**
 * The ONE small muted line under a box: "3 top-ups · 19 Dec · card refund until 14 Jun 2027". Every part is
 * optional (older zinc sends no count, no dates); what is missing is left out, never printed as "undefined".
 */
export function boxMuted(
  b: Pick<SourceBox, 'kind' | 'topUpCount' | 'firstTopUpAt' | 'lastTopUpAt' | 'availableUntil'> & { all?: boolean },
  t: Translate,
  locale: SupportedLocale,
  zone: string | null,
): string {
  if (b.kind === 'paynow') return t('withdrawals.sheet.toBank');
  if (b.all) return t('withdrawals.sheet.toCards');
  const parts: string[] = [];
  if (b.topUpCount != null && b.topUpCount > 0) parts.push(t('withdrawals.sheet.topUps', { count: b.topUpCount }));
  if (b.firstTopUpAt && b.lastTopUpAt) parts.push(formatEventDateRange(b.firstTopUpAt, b.lastTopUpAt, locale, zone));
  if (b.availableUntil)
    parts.push(t('withdrawals.sheet.refundUntil', { date: formatEventDate(b.availableUntil, locale, zone) }));
  if (parts.length === 0) return t('withdrawals.sheet.toCard');
  // older zinc may start the line with the deadline part: keep it a sentence
  const line = parts.join(' · ');
  return line.charAt(0).toLocaleUpperCase(locale) + line.slice(1);
}

/** A card a refund goes to, as zinc labels it: brand, last4 ('' for a wallet payment) and the wallet. */
export interface RefundCard {
  brand: string;
  last4: string;
  via: WalletVia | null;
}

/** "Visa via Google Pay" / "Visa ending 0008" / "Visa": the same naming as the boxes. */
export const refundCardTitle = (c: RefundCard, t: Translate): string => boxTitle({ kind: 'card', ...c }, t);

/** One line of the "Back to card" breakdown shown BEFORE confirm: what lands on which card. */
export interface SplitLine extends RefundCard {
  lotId: string;
  /** what lands on this card (the leg's net) */
  net: number;
  gross: number;
  fee: number;
  /** when the payment topped the wallet up (the date people recognise on their statement) */
  topUpAt: string;
  /** the last moment this payment can still be refunded to its card (zinc #125), when sent */
  refundUntil: string | null;
  /** the fee swallowed this whole leg: nothing is sent to this card, its gross only pays (part of) the fee */
  absorbed: boolean;
}

/**
 * The breakdown of a card quote, one line per payment, in zinc's order (oldest first). A leg the fee swallowed
 * (net 0) is still a line, marked `absorbed` (nothing is sent to that card), so the lines always add up: the
 * grosses to the amount, the fees to the fee, the nets to "You receive". Every figure is the quote's own.
 */
export function splitLines(quote: Pick<WithdrawalQuoteRes, 'cardLegs'> | null | undefined): SplitLine[] {
  return (quote?.cardLegs ?? []).map(l => {
    const via = walletVia(l.via);
    return {
      lotId: l.lotId,
      net: l.net,
      gross: l.gross,
      fee: l.fee,
      brand: cardBrand(l.card),
      // a wallet payment's last4 is a device token's: never shown
      last4: via ? '' : cardLast4(l.card),
      via,
      topUpAt: l.pieceCreatedAt,
      refundUntil: dateOrNull(l.refundUntil),
      absorbed: l.absorbedByFee || l.net <= 0,
    };
  });
}
