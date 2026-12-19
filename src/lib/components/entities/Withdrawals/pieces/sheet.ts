/**
 * Display helpers for the Withdraw bottom sheet (wallet redesign B). Pure: they only shape what the
 * sources listing and the quote already say. No amount, rule or request is decided here.
 */
import type { PieceCardRes, WithdrawalSourceRes, WithdrawalSourcesRes } from '$lib/api/core/data-contracts';
import { cardBrand, cardLast4 } from './badges';
import type { SourceRow } from './sources';

/** Quick amounts on the withdraw keypad (dollars); "Max" is added per source. */
export const WITHDRAW_CHIPS: readonly number[] = [10, 20, 50];

export interface SourceBox extends SourceRow {
  /** card boxes: "Visa", '' when unknown */
  brand: string;
  /** card boxes: "0008", '' when unknown */
  last4: string;
  /** card boxes: earliest / latest top-up still in this source, when zinc sends them (null until it does) */
  firstTopUpAt: string | null;
  lastTopUpAt: string | null;
}

const dateOrNull = (v: unknown): string | null =>
  typeof v === 'string' && v !== '' && !Number.isNaN(Date.parse(v)) ? v : null;

/**
 * The rows the sheet shows, with the card's brand/last4 and (optional) top-up dates. `firstTopUpAt` /
 * `lastTopUpAt` are read only if present on the response: an older zinc without them just shows no date.
 */
export function sourceBoxes(rows: readonly SourceRow[], data: Pick<WithdrawalSourcesRes, 'sources'>): SourceBox[] {
  return rows.map(r => {
    const s = data.sources.find(x => x.key === r.key) as (WithdrawalSourceRes & Record<string, unknown>) | undefined;
    const card = (s?.card ?? null) as PieceCardRes | null;
    const first = r.kind === 'card' ? dateOrNull(s?.firstTopUpAt) : null;
    const last = r.kind === 'card' ? dateOrNull(s?.lastTopUpAt) : null;
    return {
      ...r,
      brand: r.kind === 'card' ? cardBrand(card) : '',
      last4: r.kind === 'card' ? cardLast4(card) : '',
      firstTopUpAt: first ?? last,
      lastTopUpAt: last ?? first,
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
