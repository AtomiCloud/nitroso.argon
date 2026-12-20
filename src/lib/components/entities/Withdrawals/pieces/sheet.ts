/**
 * Display helpers for the Withdraw bottom sheet (wallet redesign B). Pure: they only shape what the
 * sources listing and the quote already say. No amount, rule or request is decided here.
 */
import type { PieceCardRes, WithdrawalSourceRes, WithdrawalSourcesRes } from '$lib/api/core/data-contracts';
import { formatDate, formatDateRange } from '$lib/i18n/format';
import type { SupportedLocale } from '$lib/i18n/resolve';
import { CARD_UNKNOWN_KEY, cardBrand, cardLast4 } from './badges';
import type { SourceRow } from './sources';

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
}

const dateOrNull = (v: unknown): string | null =>
  typeof v === 'string' && v !== '' && !Number.isNaN(Date.parse(v)) ? v : null;

/**
 * The rows the sheet shows, with the card's brand/last4 and (optional) top-up dates. `firstTopUpAt` /
 * `lastTopUpAt` are read only if present on the response: an older zinc without them just shows no date.
 */
export function sourceBoxes(rows: readonly SourceRow[], data: Pick<WithdrawalSourcesRes, 'sources'>): SourceBox[] {
  return rows.map(r => {
    const s: WithdrawalSourceRes | undefined = data.sources.find(x => x.key === r.key);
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

/** Same calendar day in Singapore time? (top-up dates are shown as one day when they are) */
export function sameSgDay(a: string, b: string): boolean {
  const day = (v: string) => new Date(Date.parse(v) + 8 * 3600 * 1000).toISOString().slice(0, 10);
  return day(a) === day(b);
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
export function boxTitle(b: Pick<SourceBox, 'kind' | 'brand' | 'last4' | 'via'>, t: Translate): string {
  if (b.kind === 'paynow') return t('withdrawals.sheet.payNow');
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
  b: Pick<SourceBox, 'kind' | 'topUpCount' | 'firstTopUpAt' | 'lastTopUpAt' | 'availableUntil'>,
  t: Translate,
  locale: SupportedLocale,
): string {
  if (b.kind === 'paynow') return t('withdrawals.sheet.toBank');
  const parts: string[] = [];
  if (b.topUpCount != null && b.topUpCount > 0) parts.push(t('withdrawals.sheet.topUps', { count: b.topUpCount }));
  if (b.firstTopUpAt && b.lastTopUpAt) parts.push(formatDateRange(b.firstTopUpAt, b.lastTopUpAt, locale));
  if (b.availableUntil) parts.push(t('withdrawals.sheet.refundUntil', { date: formatDate(b.availableUntil, locale) }));
  return parts.length > 0 ? parts.join(' · ') : t('withdrawals.sheet.toCard');
}
