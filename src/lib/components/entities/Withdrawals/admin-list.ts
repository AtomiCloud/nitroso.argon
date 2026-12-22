// The ADMIN withdrawals list, rendered from zinc's one-call list (GET admin/withdrawals/list): the page query, the
// validation of the answer, the part chips of a row, the lines of its expanded view and the live deadline.
// Nothing here decides whether anything may be paid: the gates stay in pieces/legs.ts and approval.ts.
import type {
  AdminListDeadlineRes,
  AdminWithdrawalListRes,
  AdminWithdrawalListRowRes,
  CardRefundPreviewRes,
  WithdrawalRes,
} from '$lib/api/core/data-contracts';
import { isPiecesFlow } from './approval';
import { cardBrand, cardLast4 } from './pieces/badges';
import { isCardRefund } from './withdrawal';
import { legacyLines, maskPhone, piecesLines, type ListLine } from './list-card';
import { withdrawalFiltersFromUrl } from './withdrawal-export';
import { pageFromParam } from './withdrawal-list';

/** rows per page of the admin list (the customer list keeps 20) */
export const ADMIN_PAGE_SIZE = 50;
const DAY_MS = 86_400_000;
/** a card window with fewer days than this is red (zinc's rule; recomputed here so an open page keeps counting down) */
export const URGENT_DAYS = 7;

export interface AdminListQuery {
  Id?: string;
  UserId?: string;
  CompleterId?: string;
  Min?: number;
  Max?: number;
  Status?: string;
  InProgress?: boolean;
  Before?: string;
  After?: string;
  Q?: string;
  Limit: number;
  Skip: number;
}

/** The URL (filters, inProgress, search, page) as the one list query. Blank filters are left out. */
export function adminListQuery(url: URL): AdminListQuery {
  const f = withdrawalFiltersFromUrl(url);
  const inProgress = url.searchParams.get('inProgress') === 'true';
  const q: AdminListQuery = {
    Limit: ADMIN_PAGE_SIZE,
    Skip: (pageFromParam(url.searchParams.get('page')) - 1) * ADMIN_PAGE_SIZE,
  };
  if (f.Id) q.Id = f.Id;
  if (f.UserId) q.UserId = f.UserId;
  if (f.CompleterId) q.CompleterId = f.CompleterId;
  if (f.Min) q.Min = parseFloat(f.Min);
  if (f.Max) q.Max = parseFloat(f.Max);
  // a combined open filter and a single status are mutually exclusive (zinc ignores Status when InProgress is set)
  if (inProgress) q.InProgress = true;
  else if (f.Status) q.Status = f.Status;
  if (f.Before) q.Before = f.Before;
  if (f.After) q.After = f.After;
  const text = (url.searchParams.get('search') ?? '').trim();
  if (text) q.Q = text;
  return q;
}

const object = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** zinc's answer, checked just enough to render it; anything partial is refused (the page then shows its error). */
export function parseAdminList(v: unknown): AdminWithdrawalListRes | null {
  if (!object(v) || !Array.isArray(v.rows) || typeof v.total !== 'number') return null;
  for (const r of v.rows) {
    if (!object(r) || !object(r.principal) || typeof r.principal.id !== 'string') return null;
    if (!object(r.principal.record) || typeof r.principal.record.amount !== 'number') return null;
    if (!object(r.principal.status)) return null;
    if (!object(r.user) || typeof r.user.id !== 'string' || typeof r.walletId !== 'string') return null;
    if (!Array.isArray(r.legs) || !Array.isArray(r.refunds) || !Array.isArray(r.plannedCards)) return null;
  }
  return v as unknown as AdminWithdrawalListRes;
}

/** A row as the withdrawal read the detail components know (principal, user, wallet, refunds, legs). */
export function rowAsWithdrawal(row: AdminWithdrawalListRowRes): WithdrawalRes {
  return {
    principal: row.principal,
    user: { id: row.user.id, username: row.user.username },
    wallet: { id: row.walletId },
    refunds: row.refunds,
    legs: row.legs,
  } as unknown as WithdrawalRes;
}

/** The refunds Approve would start, as the shape the old-style lines read (zinc's estimate has the same fields). */
const plannedAsPreview = (row: AdminWithdrawalListRowRes): CardRefundPreviewRes | null =>
  row.plannedCards.length === 0
    ? null
    : ({
        withdrawalId: row.principal.id,
        gross: row.amount,
        fee: 0,
        net: row.amount,
        fragments: row.plannedCards,
      } as CardRefundPreviewRes);

/** Every leg / refund / payee of a row for the expanded view. */
export function rowLines(row: AdminWithdrawalListRowRes): ListLine[] {
  const w = rowAsWithdrawal(row);
  return isPiecesFlow(row.principal) ? piecesLines(w) : legacyLines(w, plannedAsPreview(row));
}

export interface Chip {
  key: string;
  rail: 'Card' | 'PayNow';
  /** "Visa ••4242", "PayNow ••1234", "Card refund" */
  label: string;
  amount: number;
}

/** "Visa ••4242" / "Visa via Google Pay" / "Visa" / "" */
function cardChipLabel(
  brand: string | null | undefined,
  last4: string | null | undefined,
  via: string | null | undefined,
): string {
  const card = { brand: brand ?? '', last4: last4 ?? '' };
  const b = cardBrand(card);
  const wallet = via === 'googlepay' ? 'Google Pay' : via === 'applepay' ? 'Apple Pay' : '';
  if (wallet) return [b, `via ${wallet}`].filter(Boolean).join(' ');
  const l4 = cardLast4(card);
  return [b, l4 ? `••${l4.slice(-4)}` : ''].filter(Boolean).join(' ');
}

const phoneEnding = (phone: string | null | undefined): string => {
  const m = maskPhone(phone);
  return m ? `••${m.slice(-4)}` : '';
};

/** The small chips of a row: one per part the money goes to (a refund-less card refund is a single "Card refund"). */
export function rowChips(row: AdminWithdrawalListRowRes): Chip[] {
  const p = row.principal;
  if (isPiecesFlow(p)) {
    return row.legs
      .filter(l => !l.absorbedByFee && l.status !== 'SwitchedToPayNow')
      .map(l => ({
        key: l.id,
        rail: l.rail,
        label:
          l.rail === 'Card'
            ? cardChipLabel(l.card?.brand, l.card?.last4, l.via) || 'Card'
            : ['PayNow', phoneEnding(l.payNow?.phone)].filter(Boolean).join(' '),
        amount: l.net,
      }));
  }
  if (!isCardRefund(p.record)) {
    return [
      {
        key: p.id,
        rail: 'PayNow',
        label: ['PayNow', phoneEnding(p.record.payNowNumber ?? p.payNowPhone)].filter(Boolean).join(' '),
        amount: p.record.amount,
      },
    ];
  }
  if (row.refunds.length > 0)
    return [
      {
        key: p.id,
        rail: 'Card',
        label: row.refunds.length > 1 ? `Card ×${row.refunds.length}` : 'Card',
        amount: row.refunds.reduce((s, r) => s + r.amount, 0),
      },
    ];
  return row.plannedCards.map(c => ({
    key: c.paymentId,
    rail: 'Card' as const,
    label: cardChipLabel(c.card?.brand, c.card?.last4, c.via) || 'Card',
    amount: c.amount,
  }));
}

export interface DeadlineView {
  /** whole days left, rounded up; 0 = closes today */
  days: number;
  urgent: boolean;
  closed: boolean;
  at: string;
}

/** The deadline as of NOW (zinc sends it as of the read; an open page keeps counting down). */
export function deadlineView(d: AdminListDeadlineRes | null | undefined, now: Date): DeadlineView | null {
  if (!d) return null;
  const at = Date.parse(d.at);
  if (!Number.isFinite(at)) return null;
  const remaining = at - now.getTime();
  const closed = remaining <= 0;
  return {
    days: Math.max(0, Math.ceil(remaining / DAY_MS)),
    urgent: closed || remaining < URGENT_DAYS * DAY_MS,
    closed,
    at: d.at,
  };
}

/** Which actions a row shows next to its amount (old style Pending only: a new-style one is acted on from its detail page). */
export function rowActions(row: AdminWithdrawalListRowRes, isAdmin: boolean): { approve: boolean; details: boolean } {
  const pending = row.principal.status?.status?.toLowerCase() === 'pending';
  return { approve: isAdmin && pending && !isPiecesFlow(row.principal), details: true };
}

/** the page of rows after one principal changed (an Approve, a live read) */
export function withPrincipal(
  rows: AdminWithdrawalListRowRes[],
  fresh: AdminWithdrawalListRowRes['principal'],
): AdminWithdrawalListRowRes[] {
  return rows.map(r => (r.principal.id === fresh.id ? { ...r, principal: fresh } : r));
}
