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

const validCard = (c: unknown): boolean => isObject(c) && str(c.brand) && str(c.last4);

/**
 * A structurally valid, internally consistent quote. Anything partial or
 * contradictory is refused: the quote drives what the customer is told and
 * whether PayNow details are demanded.
 */
export function parseQuote(value: unknown): WithdrawalQuoteRes | null {
  if (
    !isObject(value) ||
    !str(value.quoteHash) ||
    value.quoteHash.length === 0 ||
    !str(value.expiresAt) ||
    !Number.isFinite(Date.parse(value.expiresAt)) ||
    typeof value.verified !== 'boolean' ||
    typeof value.needsPayNowDetails !== 'boolean' ||
    !finite(value.totalGross) ||
    !finite(value.totalFee) ||
    !finite(value.totalNet) ||
    !Array.isArray(value.cardLegs)
  )
    return null;
  for (const leg of value.cardLegs) {
    if (
      !isObject(leg) ||
      !str(leg.lotId) ||
      !validCard(leg.card) ||
      !finite(leg.gross) ||
      !finite(leg.fee) ||
      !finite(leg.net) ||
      typeof leg.absorbedByFee !== 'boolean' ||
      typeof leg.verified !== 'boolean'
    )
      return null;
  }
  const p = value.payNowLeg;
  if (p != null) {
    if (
      !isObject(p) ||
      !finite(p.gross) ||
      !finite(p.fee) ||
      !finite(p.net) ||
      typeof p.absorbedByFee !== 'boolean' ||
      !Array.isArray(p.parts) ||
      p.parts.length === 0 ||
      !p.parts.every(part => isObject(part) && str(part.lotId) && finite(part.amount) && str(part.reason))
    )
      return null;
  }
  // contract: needsPayNowDetails iff a PayNow leg exists and is not absorbed by the fee
  const needs = p != null && (p as { absorbedByFee: boolean }).absorbedByFee === false;
  if (value.needsPayNowDetails !== needs) return null;
  return value as unknown as WithdrawalQuoteRes;
}

/**
 * The fresh quote a 409 `quote_changed` carries at `data.quote`. Only an actual
 * HTTP 409 with that code may replace the quote on screen.
 */
export function quoteFromProblem(e: ProblemLike | null | undefined): WithdrawalQuoteRes | null {
  if (!e || e.status !== 409 || problemCode(e) !== 'quote_changed') return null;
  return isObject(e.data) ? parseQuote(e.data.quote) : null;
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

/** A structurally valid pieces listing (what GET /Withdrawal/pieces returned). */
export function parsePieces(value: unknown): WithdrawalPiecesRes | null {
  if (
    !isObject(value) ||
    typeof value.verified !== 'boolean' ||
    !isObject(value.totals) ||
    !isObject(value.feeSpec) ||
    !Array.isArray(value.pieces)
  )
    return null;
  for (const p of value.pieces) {
    if (
      !isObject(p) ||
      !str(p.id) ||
      !finite(p.available) ||
      !finite(p.cardAmount) ||
      !finite(p.payNowAmount) ||
      !finite(p.blockedAmount) ||
      !str(p.createdAt)
    )
      return null;
  }
  return value as unknown as WithdrawalPiecesRes;
}

/** i18n key for a known problem code, or null so the caller falls back to the server's detail. */
export const problemI18nKey = (e: ProblemLike | null | undefined): string | null => {
  const code = problemCode(e);
  return code ? `withdrawals.pieces.problem.${code}` : null;
};
