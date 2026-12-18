import type { WithdrawalPiecesRes, WithdrawalQuoteRes } from '$lib/api/core/data-contracts';

/**
 * Problem codes of the withdrawal-pieces API contract v1 (zinc PR #88), plus
 * `pieces_not_enabled` (GET /Withdrawal/pieces while the zinc flag is off) and
 * `payee_name_invalid` (shared with the PayNow approve flow).
 */
export const PIECES_PROBLEM_CODES = [
  'pieces_not_enabled',
  'piece_not_found',
  'piece_not_withdrawable',
  'amount_invalid',
  'amount_exceeds_available',
  'quote_changed',
  'paynow_details_required',
  'paynow_phone_invalid',
  'payee_name_invalid',
  'withdrawal_flow_upgraded',
  'sync_unverified',
  'leg_not_failed',
  'leg_rail_changed',
  'pieces_unavailable',
] as const;

export type PiecesProblemCode = (typeof PIECES_PROBLEM_CODES)[number];

/** The loose shape of an API error (zinc problem details); extra fields are tolerated. */
export interface ProblemLike {
  type?: string | null;
  code?: string | null;
  status?: number | null;
  detail?: string | null;
  data?: unknown;
  quote?: unknown;
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/**
 * The contract code of an API error. zinc puts it in `code`; the problem
 * `type` URL ends with it too, so either carries it. Unknown codes → null.
 */
export function problemCode(e: ProblemLike | null | undefined): PiecesProblemCode | null {
  if (!e) return null;
  const direct = typeof e.code === 'string' ? e.code.trim().toLowerCase() : '';
  const dataCode = isObject(e.data) && typeof e.data.code === 'string' ? e.data.code.trim().toLowerCase() : '';
  for (const candidate of [direct, dataCode]) {
    const hit = PIECES_PROBLEM_CODES.find(c => c === candidate);
    if (hit) return hit;
  }
  const type = (e.type ?? '').toLowerCase();
  return PIECES_PROBLEM_CODES.find(c => type.includes(c)) ?? null;
}

export const hasProblemCode = (e: ProblemLike | null | undefined, code: PiecesProblemCode): boolean =>
  problemCode(e) === code;

const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

/** A structurally valid quote (what the server sent). Anything partial is refused. */
export function parseQuote(value: unknown): WithdrawalQuoteRes | null {
  if (
    !isObject(value) ||
    typeof value.quoteHash !== 'string' ||
    value.quoteHash.length === 0 ||
    typeof value.expiresAt !== 'string' ||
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
      typeof leg.lotId !== 'string' ||
      !isObject(leg.card) ||
      !finite(leg.gross) ||
      !finite(leg.fee) ||
      !finite(leg.net) ||
      typeof leg.absorbedByFee !== 'boolean'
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
      !Array.isArray(p.parts)
    )
      return null;
  }
  return value as unknown as WithdrawalQuoteRes;
}

/** The fresh quote a 409 quote_changed carries: the top-level `quote` field of the problem body only. */
export function quoteFromProblem(e: ProblemLike | null | undefined): WithdrawalQuoteRes | null {
  if (!e || problemCode(e) !== 'quote_changed') return null;
  return parseQuote(e.quote);
}

/**
 * Show the legacy withdraw form only when the pieces flow is definitely not
 * live: 400 pieces_not_enabled, or 404 (endpoint not deployed yet). Any other
 * failure (5xx, network, 401) is NOT a reason to fall back.
 */
export function shouldUseLegacyForm(e: ProblemLike | null | undefined): boolean {
  if (!e) return false;
  if (e.status === 404) return true;
  return e.status === 400 && problemCode(e) === 'pieces_not_enabled';
}

/**
 * Did the server definitively refuse the request (so nothing was done)? Only a
 * recognised 4xx problem is proof; a network error, 5xx or unparseable body may
 * hide a request that went through.
 */
export function isDefinitiveRejection(e: ProblemLike | null | undefined): boolean {
  if (!e) return false;
  const status = typeof e.status === 'number' ? e.status : 0;
  return status >= 400 && status < 500 && problemCode(e) !== null;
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
      typeof p.id !== 'string' ||
      !finite(p.available) ||
      !finite(p.cardAmount) ||
      !finite(p.payNowAmount) ||
      !finite(p.blockedAmount) ||
      typeof p.createdAt !== 'string'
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
