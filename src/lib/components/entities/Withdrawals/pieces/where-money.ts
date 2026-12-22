// Pure helpers for "where does this withdrawal's money go" (admin only): the top-up each card leg is taken from,
// the totals of what an Approve would send, and the PayNow phone as the admin must read it. Nothing here decides
// whether anything may be paid: the gates stay in legs.ts / approval.ts.
import type { WithdrawalLegRes } from '$lib/api/core/data-contracts';
import type { LegView } from './legs';

/** optional extra source of a top-up total by piece id (the leg slice itself carries `topUpAmount` once zinc sends it) */
export type TopUpOriginals = Record<string, number>;

export interface LegSourceLine {
  lotId: string;
  /** how much of the top-up this leg uses */
  amount: number;
  /** when the money was topped up (ISO) */
  at: string;
  /** the whole top-up, when the ledger knows it */
  topUp: number | null;
  /** Card | PayNow | AdminCredit | Promo | Unknown */
  source: string;
}

/** The top-ups behind one leg, oldest first. */
export function legSourceLines(
  leg: Pick<WithdrawalLegRes, 'slices'> | Pick<LegView, 'slices'>,
  originals: TopUpOriginals = {},
): LegSourceLine[] {
  return [...(leg.slices ?? [])]
    .map(s => ({
      lotId: s.lotId,
      amount: s.amount,
      at: s.pieceCreatedAt,
      topUp: (s as { topUpAmount?: number | null }).topUpAmount ?? originals[s.lotId] ?? null,
      source: String(s.source),
    }))
    .sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
}

const cents = (n: number): number => Math.round(n * 100);

/** gross, fee and net of the legs an Approve sends, summed in cents (a fee-absorbed leg adds its fee and no net) */
export function approveTotals(legs: Pick<LegView, 'gross' | 'fee' | 'net'>[]): {
  gross: number;
  fee: number;
  net: number;
} {
  const t = legs.reduce(
    (acc, l) => ({ gross: acc.gross + cents(l.gross), fee: acc.fee + cents(l.fee), net: acc.net + cents(l.net) }),
    { gross: 0, fee: 0, net: 0 },
  );
  return { gross: t.gross / 100, fee: t.fee / 100, net: t.net / 100 };
}

/** "+65-91234567" / "+6591234567" / "91234567" -> "+65 9123 4567"; anything else is returned as it is */
export function readablePhone(phone: string | null | undefined): string {
  const raw = (phone ?? '').trim();
  const m = /^(?:\+?65)?[-\s]?([89]\d{3})[-\s]?(\d{4})$/.exec(raw);
  return m ? `+65 ${m[1]} ${m[2]}` : raw;
}
