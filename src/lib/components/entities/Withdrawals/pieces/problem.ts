import type { WithdrawalPiecesRes, WithdrawalQuoteRes } from '$lib/api/core/data-contracts';

/**
 * Problem codes of the withdrawal-pieces API contract (zinc PR #88, v1.4), each
 * with the HTTP status the contract gives it. Errors are zinc's ordinary problem
 * JSON: the code is the LAST PATH SEGMENT of the problem `type` URL, and domain
 * fields sit under `data` (a `quote_changed` carries the fresh quote at
 * `data.quote`). Nothing is read from top-level special fields.
 */
export const PIECES_PROBLEM_STATUS = {
  pieces_not_enabled: 400,
  piece_not_found: 404,
  piece_not_withdrawable: 400,
  amount_invalid: 400,
  amount_exceeds_available: 400,
  quote_changed: 409,
  paynow_details_required: 400,
  paynow_phone_invalid: 400,
  payee_name_invalid: 400,
  withdrawal_flow_upgraded: 400,
  sync_unverified: 409,
  leg_not_failed: 409,
  leg_rail_changed: 409,
  pieces_unavailable: 409,
  legs_changed: 409,
  amount_below_fee: 400,
} as const;

export type PiecesProblemCode = keyof typeof PIECES_PROBLEM_STATUS;

export const PIECES_PROBLEM_CODES = Object.keys(PIECES_PROBLEM_STATUS) as PiecesProblemCode[];

/**
 * The loose shape of an API error. `status` must be the real HTTP status (see
 * ./call.ts): a body's own `status` field is never trusted for decisions.
 */
export interface ProblemLike {
  type?: string | null;
  status?: number | null;
  detail?: string | null;
  data?: unknown;
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** The last path segment of a problem `type` URL ("https://x/problems/quote_changed" → "quote_changed"). */
export function typeSuffix(type: string | null | undefined): string {
  const t = (type ?? '').trim().split(/[?#]/)[0].replace(/\/+$/, '');
  return (t.split(/[/:]/).pop() ?? '').toLowerCase();
}

/** The contract code of an API error, read from the type suffix. Unknown codes → null. */
export function problemCode(e: ProblemLike | null | undefined): PiecesProblemCode | null {
  if (!e) return null;
  const suffix = typeSuffix(e.type);
  return PIECES_PROBLEM_CODES.find(c => c === suffix) ?? null;
}

export const hasProblemCode = (e: ProblemLike | null | undefined, code: PiecesProblemCode): boolean =>
  problemCode(e) === code;

const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const str = (v: unknown): v is string => typeof v === 'string';

/** Card details can legitimately be unavailable (null brand / last4): the refund route stays usable. */
const nullableStr = (v: unknown): boolean => v == null || typeof v === 'string';
const validCard = (c: unknown): boolean => isObject(c) && nullableStr(c.brand) && nullableStr(c.last4);
const cents = (n: number): number => Math.round(n * 100);
const nonNeg = (v: unknown): v is number => finite(v) && v >= 0;
const validDate = (v: unknown): boolean => str(v) && Number.isFinite(Date.parse(v));

/**
 * A structurally valid, internally consistent quote. Anything partial or
 * contradictory is refused: the quote drives what the customer is told and
 * whether PayNow details are demanded. With `picks`, the quote must also be for
 * exactly those picks (same total, only picked pieces). These are cent
 * comparisons for validation only; every displayed figure is still the server's.
 */
export function parseQuote(
  value: unknown,
  picks?: readonly { lotId: string; amount: number }[],
): WithdrawalQuoteRes | null {
  if (
    !isObject(value) ||
    !str(value.quoteHash) ||
    value.quoteHash.length === 0 ||
    !validDate(value.expiresAt) ||
    typeof value.verified !== 'boolean' ||
    typeof value.needsPayNowDetails !== 'boolean' ||
    !nonNeg(value.totalGross) ||
    !nonNeg(value.totalFee) ||
    !nonNeg(value.totalNet) ||
    !Array.isArray(value.cardLegs)
  )
    return null;
  let gross = 0;
  let fee = 0;
  let net = 0;
  const lots = new Set<string>();
  const leg = (l: Record<string, unknown>): boolean => {
    if (!finite(l.gross) || l.gross <= 0 || !nonNeg(l.fee) || !nonNeg(l.net) || typeof l.absorbedByFee !== 'boolean')
      return false;
    if (cents(l.gross) - cents(l.fee) !== cents(l.net)) return false;
    // a leg is absorbed by the fee exactly when nothing is left of it
    if (l.absorbedByFee !== (cents(l.net) === 0)) return false;
    gross += cents(l.gross);
    fee += cents(l.fee);
    net += cents(l.net);
    return true;
  };
  for (const c of value.cardLegs) {
    if (
      !isObject(c) ||
      !str(c.lotId) ||
      lots.has(c.lotId) ||
      !validCard(c.card) ||
      typeof c.verified !== 'boolean' ||
      !leg(c)
    )
      return null;
    lots.add(c.lotId);
  }
  const p = value.payNowLeg;
  const partLots = new Set<string>();
  if (p != null) {
    if (!isObject(p) || !leg(p) || !Array.isArray(p.parts) || p.parts.length === 0) return null;
    let parts = 0;
    for (const part of p.parts) {
      if (
        !isObject(part) ||
        !str(part.lotId) ||
        partLots.has(part.lotId) ||
        !finite(part.amount) ||
        part.amount <= 0 ||
        !str(part.reason)
      )
        return null;
      partLots.add(part.lotId);
      parts += cents(part.amount);
    }
    if (parts !== cents(p.gross as number)) return null;
  }
  // contract: needsPayNowDetails iff a PayNow leg exists and is not absorbed by the fee
  const needs = p != null && (p as { absorbedByFee: boolean }).absorbedByFee === false;
  if (value.needsPayNowDetails !== needs) return null;
  // v1.9: a withdrawal the fee eats completely is never quoted (400 amount_below_fee)
  if (cents(value.totalNet) <= 0) return null;
  // the legs add up to the totals
  if (gross !== cents(value.totalGross) || fee !== cents(value.totalFee) || net !== cents(value.totalNet)) return null;
  if (picks) {
    if (picks.reduce((acc, x) => acc + cents(x.amount), 0) !== gross) return null;
    const picked = new Set(picks.map(x => x.lotId));
    if (![...lots, ...partLots].every(id => picked.has(id))) return null;
  }
  return value as unknown as WithdrawalQuoteRes;
}

/**
 * The fresh quote a 409 `quote_changed` carries at `data.quote`. Only an actual
 * HTTP 409 with that code may replace the quote on screen.
 */
export function quoteFromProblem(
  e: ProblemLike | null | undefined,
  picks?: readonly { lotId: string; amount: number }[],
): WithdrawalQuoteRes | null {
  if (!e || e.status !== 409 || problemCode(e) !== 'quote_changed') return null;
  return isObject(e.data) ? parseQuote(e.data.quote, picks) : null;
}

/**
 * Show the legacy withdraw form only when the pieces flow is definitely not
 * live: an actual HTTP 404 (endpoint not deployed yet), or 400
 * `pieces_not_enabled`. Any other failure (5xx, network, 401, 409) is NOT a
 * reason to fall back.
 */
export function shouldUseLegacyForm(e: ProblemLike | null | undefined): boolean {
  if (!e) return false;
  if (e.status === 404) return true;
  return e.status === 400 && problemCode(e) === 'pieces_not_enabled';
}

/**
 * Did the server definitively refuse the request (so nothing was done)? Only a
 * recognised problem code arriving with exactly the HTTP status the contract
 * gives it is proof. A network error, a 5xx, a mismatched status or an
 * unparseable body may hide a request that went through.
 */
export function isDefinitiveRejection(e: ProblemLike | null | undefined): boolean {
  const code = problemCode(e);
  return code !== null && e?.status === PIECES_PROBLEM_STATUS[code];
}

const SOURCES = ['Card', 'PayNow', 'AdminCredit', 'Promo', 'Unknown'];

/**
 * A structurally valid pieces listing: everything the screen renders or sends
 * must be well-formed (unique ids, known sources, real dates, sane amounts), or
 * the whole listing is refused and nothing can be picked.
 */
export function parsePieces(value: unknown): WithdrawalPiecesRes | null {
  if (
    !isObject(value) ||
    typeof value.verified !== 'boolean' ||
    !validDate(value.syncedAt) ||
    !isObject(value.totals) ||
    !['available', 'card', 'payNow', 'blocked'].every(k => nonNeg((value.totals as Record<string, unknown>)[k])) ||
    !isObject(value.feeSpec) ||
    !finite(value.feeSpec.percentage) ||
    !finite(value.feeSpec.flatAmount) ||
    !Array.isArray(value.pieces)
  )
    return null;
  const ids = new Set<string>();
  for (const p of value.pieces) {
    if (
      !isObject(p) ||
      !str(p.id) ||
      p.id.length === 0 ||
      ids.has(p.id) ||
      !SOURCES.includes(p.source as string) ||
      !validDate(p.createdAt) ||
      !nonNeg(p.original) ||
      !nonNeg(p.available) ||
      !nonNeg(p.cardAmount) ||
      !nonNeg(p.payNowAmount) ||
      !nonNeg(p.blockedAmount) ||
      typeof p.verified !== 'boolean' ||
      (p.card != null && !validCard(p.card)) ||
      (p.cardRailUntil != null && !validDate(p.cardRailUntil)) ||
      !nullableStr(p.payNowReason) ||
      !nullableStr(p.blockedReason)
    )
      return null;
    ids.add(p.id);
  }
  return value as unknown as WithdrawalPiecesRes;
}

/**
 * A created Pieces withdrawal: only a response that really is one may report
 * success or lift the create lock (a 2xx with an unreadable body is NOT proof).
 */
export function parseCreated(value: unknown): { id: string } | null {
  if (!isObject(value) || !isObject(value.principal) || !Array.isArray(value.legs)) return null;
  const p = value.principal;
  if (!str(p.id) || p.id.length === 0 || p.flow !== 'Pieces') return null;
  return { id: p.id };
}

/** i18n key for a known problem code, or null so the caller falls back to the server's detail. */
export const problemI18nKey = (e: ProblemLike | null | undefined): string | null => {
  const code = problemCode(e);
  return code ? `withdrawals.pieces.problem.${code}` : null;
};
