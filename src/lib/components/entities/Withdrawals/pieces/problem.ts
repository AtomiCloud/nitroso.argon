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
  beneficiary_changed: 409,
  idempotency_conflict: 409,
  wallet_busy: 409,
  // contract v2.0 (single-source withdrawals)
  source_not_found: 400,
  use_sources: 400,
  not_supported_for_single_source: 400,
} as const;

export type PiecesProblemCode = keyof typeof PIECES_PROBLEM_STATUS;

export const PIECES_PROBLEM_CODES = Object.keys(PIECES_PROBLEM_STATUS) as PiecesProblemCode[];

/**
 * Problem codes added by the zinc abuse fixes (#106 #107 #108 #109 #110), each with the HTTP status zinc
 * gives it. Same rule as above: the code is the LAST PATH SEGMENT of the problem `type`. They reach the
 * legacy create/approve/reject paths, the pieces/source paths, the deposit page and the admin leg actions.
 *
 * - amount_below_minimum / amount_invalid: #107 (minimum from Withdrawal:MinWithdrawalAmount, whole cents, > 0, at most 99,999,999.99)
 * - rate_limited / too_many_outstanding_payments: #107 (429; `Retry-After` on rate_limited)
 * - funding_frozen / withdrawals_frozen: #109 / #106 (a funding loss or a late settlement freezes the wallet)
 * - funding_unverified / funding_reversed / unknown_source / card_rail_available: #109 (why card money is
 *   not PayNow cash; also the blocked reasons of a piece) — a problem code when approve refuses on one
 * - manual_claim_* / leg_already_returned / late_* / withdrawal_in_flight: #106 (manual claim, late settlement)
 * - paynow_requires_admin: legacy approve of a PayNow withdrawal by a non-admin; payee_name_required: legacy create
 */
export const ABUSE_PROBLEM_STATUS = {
  amount_below_minimum: 400,
  rate_limited: 429,
  too_many_outstanding_payments: 429,
  funding_frozen: 409,
  withdrawals_frozen: 409,
  funding_unverified: 409,
  funding_reversed: 409,
  unknown_source: 409,
  card_rail_available: 409,
  manual_claim_required: 409,
  manual_claim_held: 409,
  manual_claim_not_held: 409,
  manual_claim_not_applicable: 409,
  manual_claim_note_required: 400,
  leg_already_returned: 409,
  late_settlement_open: 409,
  late_settlement_not_open: 409,
  late_resolution_note_required: 400,
  late_unverified: 409,
  late_probe_ambiguous: 409,
  late_check_unavailable: 409,
  withdrawal_in_flight: 409,
  paynow_details_locked: 409,
  pieces_required: 409,
  leg_required: 409,
  paynow_requires_admin: 403,
  payee_name_required: 400,
  // pay by hand (zinc: LegHandPay): what stops a hand payment, in the words the admin needs
  paid_via_invalid: 400,
  // zinc round 4: Start needs the way of paying up front, and fresh funding backing for a card-money cash-out
  paid_via_required: 400,
  card_funding_not_backed: 409,
  card_funding_unverified: 409,
  // zinc round 5 (1a): the money facts changed between the read and the locked decision; nothing was held (Start) or recorded (receipt)
  hand_pay_evidence_changed: 409,
  hand_hold_paid_via_differs: 409,
  hand_pay_note_too_long: 400,
  receipt_required: 400,
  leg_not_found: 404,
  card_cash_out_owner_only: 403,
  card_cash_out_ack_required: 409,
  card_cash_out_note_required: 409,
  refund_id_required: 409,
  refund_not_found: 409,
  refund_mismatch: 409,
  refund_failed: 409,
  refund_unverified: 502,
  refund_already_linked: 409,
  leg_not_pending: 409,
  withdrawal_not_pending: 409,
  approve_started: 409,
  airwallex_already_paid: 409,
  airwallex_in_flight: 409,
  airwallex_unconfirmed: 409,
  leg_unverified: 502,
  // zinc could not read the wallet's pieces to tell whether a PayNow part is card money: nothing changed, try again
  card_money_unverified: 409,
  // resolving a held PayNow part Airwallex paid after it had failed (owner only)
  owner_only: 403,
  resolve_note_required: 400,
  not_paid_after_failure: 409,
  paid_not_confirmed: 409,
  transfer_failed_after_proof: 409,
  // the owner's resolve of a late settlement waits until every refund tied to the part is final
  refund_outcome_pending: 409,
  // a retained refund was asked for but Airwallex lists none: only an owner can resolve past it (typed key + reason)
  refund_outcome_unknown: 409,
  override_key_mismatch: 409,
  override_reason_required: 400,
  // a refund of the part changed state (settled after it was recorded failed) while the owner resolved: the incident stays open
  refund_outcome_changed: 409,
  // switching a card part to PayNow while a refund made by hand for it may still settle
  hand_refund_on_record: 409,
  leg_changed: 409,
  leg_not_payable: 409,
  hand_hold_held: 409,
  hand_hold_required: 409,
  hand_hold_not_held: 409,
  hand_pay_too_early: 409,
  pay_by_hand_disabled: 409,
  refund_already_accounted: 409,
  refund_too_old: 409,
  // wind-down kill switches (zinc Payment:DepositsEnabled / Booking:NewBookingsEnabled): 409 on the
  // create that STARTS a top-up / a booking; everything else stays open
  deposits_disabled: 409,
  bookings_disabled: 409,
} as const;

export type AbuseProblemCode = keyof typeof ABUSE_PROBLEM_STATUS;
export const ABUSE_PROBLEM_CODES = Object.keys(ABUSE_PROBLEM_STATUS) as AbuseProblemCode[];

/** Every problem code argon knows how to explain, with its contract HTTP status. */
export const PROBLEM_STATUS: Record<PiecesProblemCode | AbuseProblemCode, number> = {
  ...PIECES_PROBLEM_STATUS,
  ...ABUSE_PROBLEM_STATUS,
};
export type KnownProblemCode = PiecesProblemCode | AbuseProblemCode;
export const KNOWN_PROBLEM_CODES = Object.keys(PROBLEM_STATUS) as KnownProblemCode[];

/**
 * The loose shape of an API error. `status` must be the real HTTP status (see
 * ./call.ts): a body's own `status` field is never trusted for decisions.
 */
export interface ProblemLike {
  type?: string | null;
  status?: number | null;
  detail?: string | null;
  data?: unknown;
  /** seconds from the `Retry-After` header of a 429 (rate_limited), when the server sent one */
  retryAfter?: number | null;
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** The last path segment of a problem `type` URL ("https://x/problems/quote_changed" → "quote_changed"). */
export function typeSuffix(type: string | null | undefined): string {
  const t = (type ?? '').trim().split(/[?#]/)[0].replace(/\/+$/, '');
  return (t.split(/[/:]/).pop() ?? '').toLowerCase();
}

/** The contract code of an API error, read from the type suffix. Unknown codes → null. */
export function problemCode(e: ProblemLike | null | undefined): KnownProblemCode | null {
  if (!e) return null;
  const suffix = typeSuffix(e.type);
  return KNOWN_PROBLEM_CODES.find(c => c === suffix) ?? null;
}

export const hasProblemCode = (e: ProblemLike | null | undefined, code: KnownProblemCode): boolean =>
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
    !Array.isArray(value.cardLegs) ||
    !('payNowLeg' in value)
  )
    return null;
  let gross = 0;
  let fee = 0;
  let net = 0;
  const lots = new Set<string>();
  // how much of each picked lot the quote actually charges (card leg + PayNow parts)
  const funded = new Map<string, number>();
  const fund = (id: string, amount: number) => funded.set(id, (funded.get(id) ?? 0) + cents(amount));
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
    fund(c.lotId, c.gross as number);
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
      fund(part.lotId, part.amount);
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
    // every picked lot is charged exactly what was picked (either rail, or both together), and nothing else
    if (funded.size !== picks.length) return null;
    if (!picks.every(x => funded.get(x.lotId) === cents(x.amount))) return null;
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

/** Like {@link quoteFromProblem}, with a caller-supplied quote parser (v2.0 source quotes). */
export function quoteFromProblemWith(
  e: ProblemLike | null | undefined,
  parse: (value: unknown) => WithdrawalQuoteRes | null,
): WithdrawalQuoteRes | null {
  if (!e || e.status !== 409 || problemCode(e) !== 'quote_changed') return null;
  return isObject(e.data) ? parse(e.data.quote) : null;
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
  return code !== null && e?.status === PROBLEM_STATUS[code];
}

const SOURCES = ['Card', 'PayNow', 'AdminCredit', 'Promo', 'Unknown'];
/** a real cent amount: piece amounts are floored to cents by the server, sub-cent values are malformed */
const isCents = (v: unknown): v is number => nonNeg(v) && Math.abs(v * 100 - Math.round(v * 100)) < 1e-6;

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
    !['available', 'card', 'payNow', 'blocked'].every(k => isCents((value.totals as Record<string, unknown>)[k])) ||
    !isObject(value.feeSpec) ||
    !nonNeg(value.feeSpec.percentage) ||
    !nonNeg(value.feeSpec.flatAmount) ||
    (value.feeSpec.cap != null && !nonNeg(value.feeSpec.cap)) ||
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
      !isCents(p.original) ||
      !isCents(p.available) ||
      !isCents(p.cardAmount) ||
      !isCents(p.payNowAmount) ||
      !isCents(p.blockedAmount) ||
      // the rails never add up to more than what is available (flooring may leave sub-cent dust out)
      cents(p.cardAmount) + cents(p.payNowAmount) + cents(p.blockedAmount) > cents(p.available) ||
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

/** A leg's money is sane: cents, gross - fee = net, a live leg carries money, absorbed <=> nothing left. */
function legMoneyOk(l: Record<string, unknown>): boolean {
  const amount = (v: unknown): v is number => isCents(v);
  if (!amount(l.gross) || !amount(l.fee) || !amount(l.net)) return false;
  if (cents(l.gross) - cents(l.fee) !== cents(l.net)) return false;
  if (typeof l.absorbedByFee !== 'boolean') return false;
  if (l.absorbedByFee) return cents(l.net) === 0;
  return l.status === 'SwitchedToPayNow' || l.status === 'Cancelled' || cents(l.gross) > 0;
}

const WITHDRAWAL_STATUSES = ['Pending', 'Processing', 'Completed', 'RequireManualIntervention', 'Cancel', 'Rejected'];
const LEG_STATUSES = ['Pending', 'Processing', 'Completed', 'Failed', 'SwitchedToPayNow', 'Cancelled', 'Skipped'];

/**
 * A Pieces withdrawal as returned by a mutation. `expect` ties it to the request: the id of the
 * withdrawal acted on, the quote it was created from, its total, the status it should now be in
 * and (for a PayNow details update) the normalised beneficiary that was submitted. Every leg must
 * be a real leg; anything else is not proof the action happened.
 */
export function parseCreated(
  value: unknown,
  expect: {
    id?: string;
    quoteHash?: string;
    totalGross?: number;
    status?: string;
    clientRequestId?: string;
    payNow?: { fullName: string; phone: string };
    /** v2.0: the source the withdrawal was asked from (checked when the server names one) */
    source?: string;
  } = {},
): { id: string } | null {
  if (!isObject(value) || !isObject(value.principal) || !Array.isArray(value.legs) || value.legs.length === 0)
    return null;
  const legsOk = value.legs.every(
    l =>
      isObject(l) &&
      str(l.id) &&
      l.id.length > 0 &&
      legMoneyOk(l) &&
      (l.rail === 'Card' || l.rail === 'PayNow') &&
      LEG_STATUSES.includes(l.status as string) &&
      finite(l.gross),
  );
  if (!legsOk) return null;
  const p = value.principal;
  if (!str(p.id) || p.id.length === 0 || p.flow !== 'Pieces') return null;
  if (!isObject(p.record) || !finite(p.record.amount) || p.record.method !== 'Pieces') return null;
  if (!isObject(p.status) || !str(p.status.status) || !WITHDRAWAL_STATUSES.includes(p.status.status)) return null;
  if (expect.id !== undefined && p.id !== expect.id) return null;
  if (expect.quoteHash !== undefined && p.quoteHash !== expect.quoteHash) return null;
  if (expect.totalGross !== undefined && cents(p.record.amount) !== cents(expect.totalGross)) return null;
  if (expect.status !== undefined && p.status.status !== expect.status) return null;
  if (expect.clientRequestId !== undefined && p.clientRequestId !== expect.clientRequestId) return null;
  if (expect.source !== undefined && p.source != null && (!isObject(p.source) || p.source.key !== expect.source))
    return null;
  if (
    expect.payNow !== undefined &&
    (p.payNowFullName !== expect.payNow.fullName || p.payNowPhone !== expect.payNow.phone)
  )
    return null;
  return { id: p.id };
}

/** i18n key for a known problem code, or null so the caller falls back to the server's detail. */
export const problemI18nKey = (e: ProblemLike | null | undefined): string | null => {
  const code = problemCode(e);
  return code ? `withdrawals.pieces.problem.${code}` : null;
};

type Translate = (key: string, values?: Record<string, string | number>) => string;

/** Retry-After seconds as a whole, positive, sane number; anything else is "unknown". */
export function retryAfterSeconds(e: ProblemLike | null | undefined): number | null {
  const v = e?.retryAfter;
  return typeof v === 'number' && Number.isFinite(v) && v > 0 && v <= 3600 ? Math.ceil(v) : null;
}

/**
 * The text to show for a failed money call: our own translated message for a code we know (so every locale
 * reads it), with the `Retry-After` wait on a 429 rate limit; otherwise the server's own detail, else `fallback`.
 */
export function describeProblem(e: ProblemLike | null | undefined, t: Translate, fallback: string): string {
  const code = problemCode(e);
  if (code === 'rate_limited') {
    const seconds = retryAfterSeconds(e);
    return seconds != null
      ? t('withdrawals.pieces.problem.rate_limited_wait', { seconds })
      : t('withdrawals.pieces.problem.rate_limited');
  }
  if (code) return t(`withdrawals.pieces.problem.${code}`);
  const detail = typeof e?.detail === 'string' ? e.detail.trim() : '';
  return detail !== '' ? detail : fallback;
}

/**
 * zinc #133: a wallet whose pieces cannot be built exactly answers 409 `pieces_unavailable` with
 * `data.legacyWithdrawal: true`. The customer then keeps the classic withdraw form (same wallet).
 * Without the flag the 409 is the plain "paused, contact support" refusal. Real HTTP 409 only.
 */
export function isLegacyWithdrawalFallback(e: ProblemLike | null | undefined): boolean {
  if (!e || e.status !== 409 || problemCode(e) !== 'pieces_unavailable') return false;
  return isObject(e.data) && e.data.legacyWithdrawal === true;
}
