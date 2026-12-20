import type { WithdrawalPrincipalRes } from '$lib/api/core/data-contracts';
import { OPEN_WITHDRAWAL_STATUSES } from '../Wallets/wallet-home';

export function isOpenWithdrawal(row: Pick<WithdrawalPrincipalRes, 'status'>): boolean {
  return OPEN_WITHDRAWAL_STATUSES.some(status => status === row.status?.status);
}

const timestamp = (value: string | null | undefined): number => {
  const parsed = value ? Date.parse(value) : NaN;
  return Number.isFinite(parsed) ? parsed : 0;
};

/** Prefer the later observation, or the newer syncedAt when both have it. Merge before pagination. */
export function mergeStatusRows<T extends { id: string; syncedAt?: string | null }>(
  rows: T[],
  compare: (a: T, b: T) => number,
): T[] {
  const byId = new Map<string, T>();
  for (const row of rows) {
    const before = byId.get(row.id);
    if (!before || !before.syncedAt || !row.syncedAt || timestamp(row.syncedAt) >= timestamp(before.syncedAt)) {
      byId.set(row.id, row);
    }
  }
  return [...byId.values()].sort(compare);
}

export function mergeWithdrawals(rows: WithdrawalPrincipalRes[]): WithdrawalPrincipalRes[] {
  return mergeStatusRows(rows, (a, b) => timestamp(b.createAt) - timestamp(a.createAt) || a.id.localeCompare(b.id));
}

/** Live polling must remove settled rows from an open-only view. */
export function updateWithdrawalRows(
  rows: WithdrawalPrincipalRes[],
  fresh: WithdrawalPrincipalRes,
  onlyOpen: boolean,
): WithdrawalPrincipalRes[] {
  const updated = rows.map(row => (row.id === fresh.id ? fresh : row));
  return onlyOpen ? updated.filter(isOpenWithdrawal) : updated;
}

/** A combined open filter and a single status are mutually exclusive. */
export function withdrawalStatusQuery(params: URLSearchParams, onlyOpen: boolean, status = ''): URLSearchParams {
  const query = new URLSearchParams(params);
  query.delete('status');
  query.delete('inProgress');
  if (onlyOpen) query.set('inProgress', 'true');
  else if (status) query.set('status', status);
  return query;
}

/**
 * Page size for the withdrawals list (admin + wallet owner views).
 *
 * 20 keeps a long history list scannable on one screen; matches the
 * bookings list convention.
 */
export const WITHDRAWAL_PAGE_SIZE = 20;

/**
 * Rows per GET Withdrawal call while assembling the full client-side
 * list. zinc's shared Limit validator rejects anything above 100, so
 * the loader pages with Limit/Skip chunks of this size until a short
 * page comes back.
 */
export const WITHDRAWAL_FETCH_PAGE = 100;

/**
 * Hard cap on TOTAL rows the loader assembles across chunked calls.
 *
 * Pagination alone is useless without search, and the endpoint has no
 * username/email/confirmation filter — so we pull the history in
 * WITHDRAWAL_FETCH_PAGE chunks and search client-side against fields
 * the row actually carries. 5000 is well above the realistic admin
 * volume and bounds the ordinary history to 50 requests. The open-only
 * view reads up to this many per status (150 requests across three statuses),
 * then merges, sorts and caps the combined result at this limit.
 */
export const WITHDRAWAL_FETCH_LIMIT = 5000;

/**
 * Whether a single withdrawal row matches the user-typed search term.
 *
 * The list endpoint returns `WithdrawalPrincipalRes` rows without the
 * owning `User`, so we can only filter against row-local fields:
 *   - withdrawal id (UUID substring)
 *   - PayNow number (8-digit string; for PayNow records)
 *   - payout confirmation number (for PayNow + manual completes)
 *   - amount (as a plain numeric string, so "10" matches $10 rows)
 *
 * Username / email are intentionally NOT searched here — they would
 * require an API change to surface on the list response, and we're
 * scoped to the list view.
 *
 * Matching is case-insensitive substring. A blank/whitespace search
 * term matches everything (no filter). Inputs are NOT trimmed: the
 * caller decides.
 */
export function withdrawalMatchesSearch(row: WithdrawalPrincipalRes, search: string): boolean {
  const trimmed = search.trim();
  if (trimmed.length === 0) return true;
  const needle = trimmed.toLowerCase();

  if (row.id != null && row.id.toLowerCase().includes(needle)) return true;

  const payNow = row.record?.payNowNumber;
  if (payNow != null && payNow.toLowerCase().includes(needle)) return true;

  const confirmation = row.payout?.confirmationNumber;
  if (confirmation != null && confirmation.toLowerCase().includes(needle)) {
    return true;
  }

  // amount can be a fraction (e.g. "10.50") — compare both the raw
  // string and the integer portion so typing "10" still matches $10
  if (typeof row.record?.amount === 'number') {
    const amountString = `${row.record.amount}`;
    if (amountString.toLowerCase().includes(needle)) return true;
  }

  return false;
}

/**
 * Read the 1-indexed page number off a `?page=` query param.
 *
 * The URL is the single source of truth for which page the list shows, so
 * this runs on every render and must never throw or produce a page the
 * list cannot render. Anything that is not a positive integer — absent,
 * blank, "abc", "0", "-2", "1.5" — reads as page 1: a hand-edited or
 * truncated link should land somewhere useful rather than on an empty
 * list.
 *
 * Deliberately stricter than `parseInt`, which would read "3abc" as 3.
 * A page number is either a whole number or it is nonsense.
 *
 * Well-formed but out-of-RANGE pages are NOT handled here — the total is
 * not known until the rows are filtered. The caller clamps (see `safePage`
 * in the withdrawals list).
 */
export function pageFromParam(raw: string | null | undefined): number {
  // Number("") and Number(null) are both 0, which fails the >= 1 test and
  // falls through to 1 — the same answer the explicit checks would give.
  const n = Number(raw);
  if (!Number.isInteger(n) || n < 1) return 1;
  return n;
}

/**
 * Slice a row array for the requested (1-indexed) page at `pageSize`.
 *
 * `page` must be a positive integer; out-of-range pages return an
 * empty array (the caller renders the "no results on this page"
 * state). Inputs are typed loosely so the caller doesn't have to
 * pre-validate `page` from a query string.
 */
export function paginateWithdrawals<T>(rows: T[], page: number, pageSize: number): T[] {
  if (!Number.isFinite(page) || page < 1) return [];
  if (!Number.isFinite(pageSize) || pageSize < 1) return [];
  const start = (page - 1) * pageSize;
  if (start >= rows.length) return [];
  return rows.slice(start, start + pageSize);
}

/**
 * Total page count for a result set at the given page size.
 *
 * Empty sets render as a single empty page (so "Page 1 of 1" stays
 * truthful), matching how svelte-i18n's "pageOf" reads.
 */
export function totalPages(rows: unknown[] | { length: number }, pageSize: number): number {
  const len = rows?.length ?? 0;
  if (!Number.isFinite(pageSize) || pageSize < 1) return 1;
  return Math.max(1, Math.ceil(len / pageSize));
}
