import type {
  PieceCardRes,
  CreateSourceWithdrawalReq,
  WithdrawalQuoteRes,
  WithdrawalSourceRes,
  WithdrawalSourcesRes,
} from '$lib/api/core/data-contracts';
import { cardLabel } from './badges';
import { parseQuote } from './problem';
import { belowMinimum, MIN_WITHDRAWAL_AMOUNT } from '../minimum';
import { parseAmountInput, toCents, type AmountError } from './validation';

/**
 * Contract v2.0: single-source withdrawals. The customer picks ONE source (a
 * card, refunded to that card, or PayNow) and an amount; zinc allocates the
 * pieces inside it. Every figure shown comes from the server; this module only
 * validates, formats and gates.
 */

/** The key of the one PayNow source. */
export const PAYNOW_SOURCE = 'paynow';

/**
 * zinc #125 "Back to card": the key of the ONE card choice over every card the customer paid with. zinc splits
 * the amount over the card payments (oldest first, one refund per payment, each to its own payment) and the
 * quote lists where each part goes. Sent as `allCards` beside `sources`; older zinc does not send it.
 */
export const ALL_CARDS_SOURCE = 'card';

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const str = (v: unknown): v is string => typeof v === 'string';
const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const nonNeg = (v: unknown): v is number => finite(v) && v >= 0;
const validDate = (v: unknown): boolean => str(v) && Number.isFinite(Date.parse(v));
const nullableStr = (v: unknown): boolean => v == null || typeof v === 'string';
/** a real cent amount: source amounts are floored to cents by the server, sub-cent values are malformed */
const isCents = (v: unknown): v is number => nonNeg(v) && Math.abs(v * 100 - Math.round(v * 100)) < 1e-6;

function validSource(s: unknown): s is WithdrawalSourceRes {
  if (!isObject(s) || !str(s.key) || s.key.trim() === '') return false;
  if (s.kind !== 'card' && s.kind !== 'paynow') return false;
  // the PayNow row is exactly the `paynow` key; a card row never is
  if ((s.kind === 'paynow') !== (s.key === PAYNOW_SOURCE)) return false;
  if (!isCents(s.available) || typeof s.verified !== 'boolean') return false;
  if (s.card != null && !(isObject(s.card) && nullableStr(s.card.brand) && nullableStr(s.card.last4))) return false;
  if (s.availableUntil != null && !validDate(s.availableUntil)) return false;
  // additive wallet fields (zinc groups Google Pay / Apple Pay into one source): all optional, old zinc omits them
  if (!nullableStr(s.via) || !nullableStr(s.afterAvailableUntil)) return false;
  if (s.topUpCount != null && !(nonNeg(s.topUpCount) && Number.isInteger(s.topUpCount))) return false;
  if (s.reasons != null && !(Array.isArray(s.reasons) && s.reasons.every(str))) return false;
  return true;
}

/**
 * A structurally valid sources listing (unique keys, at most one PayNow row,
 * real amounts and dates), or null: nothing can be picked from a listing that
 * cannot be fully trusted.
 */
export function parseSources(value: unknown): WithdrawalSourcesRes | null {
  if (
    !isObject(value) ||
    typeof value.verified !== 'boolean' ||
    !validDate(value.syncedAt) ||
    !isObject(value.feeSpec) ||
    !nonNeg(value.feeSpec.percentage) ||
    !nonNeg(value.feeSpec.flatAmount) ||
    (value.feeSpec.cap != null && !nonNeg(value.feeSpec.cap)) ||
    !Array.isArray(value.sources) ||
    !value.sources.every(validSource)
  )
    return null;
  const keys = new Set((value.sources as WithdrawalSourceRes[]).map(s => s.key));
  if (keys.size !== value.sources.length) return null;
  // "Back to card" (zinc #125): optional, but when sent it must be exactly the all-cards card row
  const all: unknown = value.allCards;
  if (all != null && !(validSource(all) && all.key === ALL_CARDS_SOURCE && all.kind === 'card' && !keys.has(all.key)))
    return null;
  return value as unknown as WithdrawalSourcesRes;
}

/** One row of the withdraw screen. */
export interface SourceRow {
  key: string;
  kind: 'card' | 'paynow';
  /** "Visa •••• 4242"; '' when the card details are unknown; null for PayNow */
  cardLabel: string | null;
  available: number;
  availableCents: number;
  /** card rows: after this, (part of) the card money moves to PayNow */
  availableUntil: string | null;
  verified: boolean;
  /** nothing to withdraw from this row right now */
  disabled: boolean;
}

/** zinc sends the "Back to card" choice: the sheet shows TWO choices (Back to card, PayNow) instead of one box per card. */
export const hasAllCards = (res: Pick<WithdrawalSourcesRes, 'allCards'> | null | undefined): boolean =>
  res?.allCards != null && res.allCards.key === ALL_CARDS_SOURCE;

/**
 * The rows of the withdraw screen. With "Back to card" (zinc #125): exactly two, Back to card then PayNow. Without
 * it (older zinc): card rows in the server's order (oldest money first), then the PayNow row. Promo is never listed.
 */
export function sourceRows(res: Pick<WithdrawalSourcesRes, 'sources' | 'allCards'>): SourceRow[] {
  const row = (s: WithdrawalSourceRes): SourceRow => ({
    key: s.key,
    kind: s.kind,
    cardLabel: s.kind === 'card' ? cardLabel(s.card) : null,
    available: s.available,
    availableCents: toCents(s.available),
    availableUntil: s.kind === 'card' ? (s.availableUntil ?? null) : null,
    verified: s.verified,
    disabled: toCents(s.available) <= 0,
  });
  const cards = hasAllCards(res) ? [row(res.allCards!)] : res.sources.filter(s => s.kind === 'card').map(row);
  return [...cards, ...res.sources.filter(s => s.kind === 'paynow').map(row)];
}

/** The first row that has money, so the screen opens on something withdrawable. */
export const defaultSource = (rows: readonly SourceRow[]): string | null => rows.find(r => !r.disabled)?.key ?? null;

/** `belowMinimum` (zinc #107): under the minimum withdrawal and not the source's whole remaining balance */
export type SourceAmountError = AmountError | 'exceedsAvailable' | 'belowMinimum';

export interface SourceAmountCheck {
  error: SourceAmountError | null;
  amount: number;
  cents: number;
}

/** What the user typed, checked against the chosen row (display validation; the server is authoritative). */
export function checkSourceAmount(
  text: string | null | undefined,
  row: Pick<SourceRow, 'availableCents'>,
  minimum: number = MIN_WITHDRAWAL_AMOUNT,
): SourceAmountCheck {
  const parsed = parseAmountInput(text);
  if (parsed.error != null) return { error: parsed.error, amount: 0, cents: 0 };
  // source amounts are floored to cents by the server, so the displayed amount is always withdrawable
  if (parsed.cents > row.availableCents)
    return { error: 'exceedsAvailable', amount: parsed.amount, cents: parsed.cents };
  // the minimum applies to the amount asked, but the WHOLE remaining balance of the source always goes (zinc #107)
  if (belowMinimum(parsed.amount, row.availableCents / 100, minimum))
    return { error: 'belowMinimum', amount: parsed.amount, cents: parsed.cents };
  return { error: null, amount: parsed.amount, cents: parsed.cents };
}

/** What is priced and sent: one source and an amount (2dp). */
export interface SourceRequest {
  source: string;
  amount: number;
}

/** A stable name for "this source and this amount": a quote is only shown for the request it priced. */
export const sourceRequestKey = (r: SourceRequest | null | undefined): string =>
  r ? `${r.source}#${toCents(r.amount)}` : '';

/**
 * A quote that really prices THIS request: well-formed (see parseQuote), the
 * source echoed (zinc sends it as an object {key, kind, card}), the gross equal
 * to the amount asked, and the legs of the right rail only (a card source pays
 * card legs only; PayNow has exactly its one leg).
 */
export function parseSourceQuote(value: unknown, req: SourceRequest): WithdrawalQuoteRes | null {
  const q = parseQuote(value);
  if (!q) return null;
  const src: unknown = q.source;
  if (!isObject(src) || src.key !== req.source) return null;
  if (src.kind !== (req.source === PAYNOW_SOURCE ? 'paynow' : 'card')) return null;
  if (toCents(q.totalGross) !== toCents(req.amount)) return null;
  if (req.source === PAYNOW_SOURCE) {
    if (q.cardLegs.length !== 0 || q.payNowLeg == null) return null;
  } else if (q.payNowLeg != null || q.cardLegs.length === 0) return null;
  return q;
}

/**
 * The create body. PayNow name + phone travel iff the source is PayNow (the contract requires them
 * exactly then); a card withdrawal never carries them.
 */
export function buildSourceCreateReq(
  req: SourceRequest,
  quote: Pick<WithdrawalQuoteRes, 'quoteHash'>,
  details: { payNowFullName: string; payNowPhone: string } | null,
  clientRequestId: string,
): CreateSourceWithdrawalReq | null {
  const body: CreateSourceWithdrawalReq = {
    source: req.source,
    amount: req.amount,
    quoteHash: quote.quoteHash,
    clientRequestId,
  };
  if (req.source === PAYNOW_SOURCE) {
    if (!details) return null;
    body.payNowFullName = details.payNowFullName;
    body.payNowPhone = details.payNowPhone;
  }
  return body;
}

/** The problem codes that mean the listing on screen is out of date: reload it. */
export const STALE_SOURCE_CODES: readonly string[] = ['amount_exceeds_available', 'source_not_found'];

/** `data.available` of an amount_exceeds_available problem, when the server sent one. */
export function availableFromProblem(data: unknown): number | null {
  return isObject(data) && isCents(data.available) ? data.available : null;
}

/**
 * True only when the quote prices exactly what is on screen: same source, and a gross equal (to the cent) to
 * the parsed amount. The Confirm button is gated on this so what the button says is what is sent.
 */
export function quoteMatchesRequest(
  quote: Pick<WithdrawalQuoteRes, 'totalGross' | 'source'> | null | undefined,
  req: SourceRequest | null | undefined,
): boolean {
  if (!quote || !req) return false;
  const src: unknown = quote.source;
  return isObject(src) && src.key === req.source && toCents(quote.totalGross) === toCents(req.amount);
}

/** What the Confirm button states, taken from the QUOTE (never from the typed text): rail, gross and card. */
export function confirmAction(
  quote: Pick<WithdrawalQuoteRes, 'totalGross' | 'totalNet' | 'source'>,
): { rail: 'paynow'; gross: number; net: number } | { rail: 'card'; gross: number; net: number; card: string } {
  const src: unknown = quote.source;
  const card = isObject(src) && isObject(src.card) ? (src.card as unknown as PieceCardRes) : null;
  if (isObject(src) && src.kind === 'paynow') return { rail: 'paynow', gross: quote.totalGross, net: quote.totalNet };
  return { rail: 'card', gross: quote.totalGross, net: quote.totalNet, card: cardLabel(card) };
}
