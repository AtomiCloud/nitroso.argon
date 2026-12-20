import type { Api } from '$lib/api/core/Api';
import type { WalletPrincipalRes, WithdrawalPrincipalRes } from '$lib/api/core/data-contracts';

export interface WalletTotals {
  /** balance: free to spend or withdraw */
  usable: number;
  /** separate from balance: money on its way out */
  held: number;
  /** separate from balance: money committed to Pending or Buying bookings */
  inBookings: number;
}

const safe = (n: number | null | undefined): number => (typeof n === 'number' && Number.isFinite(n) ? n : 0);

/** Keep usable balance and the two reserves separate; reserves cannot be spent. */
export function walletTotals(
  w: Pick<WalletPrincipalRes, 'usable' | 'withdrawReserve' | 'bookingReserve'>,
): WalletTotals {
  return { usable: safe(w.usable), held: safe(w.withdrawReserve), inBookings: safe(w.bookingReserve) };
}

export const OPEN_WITHDRAWAL_STATUSES = ['Pending', 'Processing', 'RequireManualIntervention'] as const;
export type OpenWithdrawal = Pick<WithdrawalPrincipalRes, 'id'>;

/** The customer's withdrawals page, where the existing Withdraw flow lives. */
export function withdrawalsHref(userId: string | null | undefined): string {
  return userId ? `/withdrawals?userId=${encodeURIComponent(userId)}` : '/withdrawals';
}

/** One open withdrawal goes straight to its status; otherwise show only open ones. */
export function openWithdrawalsHref(userId: string | null | undefined, rows: OpenWithdrawal[] | null): string {
  if (rows?.length === 1) return `/withdrawals/${encodeURIComponent(rows[0].id)}`;
  const base = withdrawalsHref(userId);
  return `${base}${userId ? '&' : '?'}inProgress=true`;
}

/** Two rows per open status suffice to distinguish one withdrawal from several. */
export async function loadOpenWithdrawals(
  api: Pick<Api, 'vWithdrawalDetail'>,
  userId: string,
): Promise<OpenWithdrawal[]> {
  const pages = await Promise.all(
    OPEN_WITHDRAWAL_STATUSES.map(async Status => {
      const response = await api.vWithdrawalDetail('1.0', { UserId: userId, Status, Limit: 2 });
      if (!response.ok) throw new Error('Open withdrawals unavailable');
      return response.data;
    }),
  );
  return [...new Map(pages.flat().map(row => [row.id, row])).values()];
}

export function bookingsHref(userId: string | null | undefined): string {
  // The API accepts one status; both Pending and Buying can hold money.
  return userId ? `/bookings?userId=${encodeURIComponent(userId)}` : '/bookings';
}
