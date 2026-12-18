import type { WithdrawalPickReq, WithdrawalPieceRes } from '$lib/api/core/data-contracts';
import { centsToText, parseAmountInput, toCents, type AmountError } from './validation';

/** What the user is doing with one piece row. */
export interface PickInput {
  checked: boolean;
  /** exactly what is in the amount box */
  amountText: string;
}
export type Selection = Readonly<Record<string, PickInput>>;

/**
 * Cents of a piece that can leave the wallet at all (card + PayNow parts). A
 * piece with nothing blocked is simply its server-supplied `available`; only a
 * partly blocked piece sums the server's own card and PayNow parts (never a
 * client subtraction of two rounded figures).
 */
export function withdrawableCents(p: WithdrawalPieceRes): number {
  return p.blockedAmount > 0 ? toCents(p.cardAmount) + toCents(p.payNowAmount) : toCents(p.available);
}

export const isWithdrawable = (p: WithdrawalPieceRes): boolean => withdrawableCents(p) > 0;

/** Default: nothing ticked; each box already holds the full withdrawable amount (2dp). */
export function initialSelection(pieces: readonly WithdrawalPieceRes[]): Selection {
  return Object.fromEntries(pieces.map(p => [p.id, { checked: false, amountText: centsToText(withdrawableCents(p)) }]));
}

/** Tick every withdrawable piece (amounts untouched unless they were empty/invalid). */
export function selectAll(pieces: readonly WithdrawalPieceRes[], sel: Selection): Selection {
  const next: Record<string, PickInput> = { ...sel };
  for (const p of pieces) {
    if (!isWithdrawable(p)) continue;
    const cur = next[p.id];
    const text =
      cur && parseAmountInput(cur.amountText).error == null ? cur.amountText : centsToText(withdrawableCents(p));
    next[p.id] = { checked: true, amountText: text };
  }
  return next;
}

export function clearAll(sel: Selection): Selection {
  return Object.fromEntries(Object.entries(sel).map(([id, v]) => [id, { ...v, checked: false }]));
}

export const allSelected = (pieces: readonly WithdrawalPieceRes[], sel: Selection): boolean => {
  const eligible = pieces.filter(isWithdrawable);
  return eligible.length > 0 && eligible.every(p => sel[p.id]?.checked === true);
};

export type PickError = AmountError | 'exceedsAvailable';

export interface BuiltPicks {
  picks: WithdrawalPickReq[];
  errors: Record<string, PickError>;
  /** a stable string for "these exact picks" — a quote is only valid for the picks it priced */
  key: string;
}

/**
 * The picks to send: every ticked, withdrawable piece with a valid amount no
 * bigger than its withdrawable part. Invalid rows are reported in `errors` and
 * left out of `picks` — the caller must not quote/submit while `errors` is
 * non-empty.
 */
export function buildPicks(pieces: readonly WithdrawalPieceRes[], sel: Selection): BuiltPicks {
  const picks: WithdrawalPickReq[] = [];
  const errors: Record<string, PickError> = {};
  for (const p of pieces) {
    const input = sel[p.id];
    if (!input?.checked) continue;
    if (!isWithdrawable(p)) continue;
    const parsed = parseAmountInput(input.amountText);
    if (parsed.error != null) {
      errors[p.id] = parsed.error;
      continue;
    }
    // piece amounts are floored to cents by the server (v1.9), so a displayed amount is always pickable
    if (parsed.cents > withdrawableCents(p)) {
      errors[p.id] = 'exceedsAvailable';
      continue;
    }
    picks.push({ lotId: p.id, amount: parsed.amount });
  }
  return { picks, errors, key: picksKey(picks) };
}

export const picksKey = (picks: readonly WithdrawalPickReq[]): string =>
  picks.map(p => `${p.lotId}:${toCents(p.amount)}`).join('|');

/**
 * After the balance changed under the customer (create refused with
 * amount_exceeds_available / piece_not_withdrawable / piece_not_found): keep
 * their ticked picks on the freshly loaded pieces where still valid, clamping
 * each amount to what is now available. Pieces that vanished or are no longer
 * withdrawable are dropped. An amount that is not valid text resets to the
 * full amount rather than being guessed.
 */
export function reconcileSelection(old: Selection, pieces: readonly WithdrawalPieceRes[]): Selection {
  const next: Record<string, PickInput> = { ...initialSelection(pieces) };
  for (const p of pieces) {
    const prev = old[p.id];
    if (!prev?.checked || !isWithdrawable(p)) continue;
    const max = withdrawableCents(p);
    const parsed = parseAmountInput(prev.amountText);
    const cents = parsed.error == null ? Math.min(parsed.cents, max) : max;
    next[p.id] = { checked: true, amountText: centsToText(cents) };
  }
  return next;
}
