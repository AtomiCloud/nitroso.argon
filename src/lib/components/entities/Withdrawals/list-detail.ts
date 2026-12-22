// The admin list rows already carry the customer, the legs and the deadline (zinc's one-call list). The ONE thing they do
// not carry is the classic PayNow-card warning ("part of this PayNow payout could have been refunded to a card"): it needs
// the gateway's refund list on zinc's side, so it is read on demand, for the ONE row an admin expands.
import type { CardRefundPreviewRes, WithdrawalRes } from '$lib/api/core/data-contracts';
import { isPiecesFlow } from './approval';
import { callPieces, type PiecesCall } from './pieces/call';
import { cardCheck, parseOwner, parsePool, type CardCheck } from './paynow-card-check';
import { parseCardRefundPreview } from './card-refund-preview';
import { isCardRefund } from './withdrawal';

/** what one expanded row needs beyond what the list gave it */
export interface ListDetail {
  withdrawal: WithdrawalRes;
  /** old-style PayNow, Pending: could part of it go back to a card instead? (null = no warning or not available) */
  check: CardCheck | null;
  /** old-style back-to-card, Pending: the exact refunds Approve would start (null when not available) */
  preview: CardRefundPreviewRes | null;
}

const object = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** the admin read of one withdrawal, validated just enough to read the wallet from it */
export function parseListWithdrawal(v: unknown, id: string): WithdrawalRes | null {
  if (!object(v) || !object(v.principal) || v.principal.id !== id) return null;
  if (!object(v.user) || !object(v.wallet)) return null;
  if (isPiecesFlow(v.principal) && !Array.isArray(v.legs)) return null;
  return v as unknown as WithdrawalRes;
}

export interface ListApi {
  detail(id: string): Promise<{ data: unknown; status?: number }>;
  refundable(userId: string): Promise<{ data: unknown; status?: number }>;
  preview(id: string): Promise<{ data: unknown; status?: number }>;
}

const orNull = async <T>(call: Promise<PiecesCall<T>>): Promise<T | null> => {
  const r = await call;
  return r.kind === 'ok' ? r.data : null;
};

/**
 * One row: the detail (a failure throws: the row shows a small "unavailable"), then, only for a Pending old-style
 * withdrawal, the one extra read it needs. Those extras never fail the row: without them there is just no warning.
 */
export async function loadListDetail(api: ListApi, id: string): Promise<ListDetail> {
  const read = await callPieces(() => api.detail(id), '');
  const withdrawal = read.kind === 'ok' ? parseListWithdrawal(read.data, id) : null;
  if (!withdrawal) throw new Error('withdrawal detail unavailable');
  const p = withdrawal.principal;
  let check: CardCheck | null = null;
  let preview: CardRefundPreviewRes | null = null;
  if (p.status?.status === 'Pending' && !isPiecesFlow(p)) {
    if (isCardRefund(p.record)) {
      if ((withdrawal.refunds ?? []).length === 0)
        preview = parseCardRefundPreview(await orNull(callPieces(() => api.preview(id), '')));
    } else {
      const who = parseOwner(withdrawal);
      const pool = who ? parsePool(await orNull(callPieces(() => api.refundable(who.userId), ''))) : null;
      check = who && pool ? cardCheck(p.record.amount, who.wallet, pool) : null;
    }
  }
  return { withdrawal, check, preview };
}
