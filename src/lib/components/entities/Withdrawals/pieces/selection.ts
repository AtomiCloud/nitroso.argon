import type { WithdrawalPickReq, WithdrawalPieceRes } from '$lib/api/core/data-contracts';
import { centsToText, parseAmountInput, toCents, type AmountError } from './validation';

/** What the user is doing with one piece row. */
export interface PickInput {
  checked: boolean;
  /** exactly what is in the amount box */
  amountText: string;
}
export type Selection = Readonly<Record<string, PickInput>>;

/** Cents of a piece that can leave the wallet at all (card + PayNow parts). Never blocked money. */
export function withdrawableCents(p: WithdrawalPieceRes): number {
  return Math.max(0, toCents(p.available) - toCents(p.blockedAmount));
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
