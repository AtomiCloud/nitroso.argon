import type { WalletPrincipalRes } from '$lib/api/core/data-contracts';

export interface WalletTotals {
  /** big number: everything in the wallet */
  total: number;
  /** free to spend or withdraw */
  usable: number;
  /** money held for a withdrawal that is being paid out */
  held: number;
  /** money held for bookings that are still being bought */
  inBookings: number;
}

const safe = (n: number | null | undefined): number => (typeof n === 'number' && Number.isFinite(n) ? n : 0);
const cents = (n: number): number => Math.round(n * 100);

/** Split the wallet for the header; sums in cents so the parts add up to the total exactly. */
export function walletTotals(
  w: Pick<WalletPrincipalRes, 'usable' | 'withdrawReserve' | 'bookingReserve'>,
): WalletTotals {
  const usable = safe(w.usable);
  const held = safe(w.withdrawReserve);
  const inBookings = safe(w.bookingReserve);
  return { total: (cents(usable) + cents(held) + cents(inBookings)) / 100, usable, held, inBookings };
}

/** The customer's withdrawals page, where the existing Withdraw flow lives. */
export function withdrawalsHref(userId: string | null | undefined): string {
  return userId ? `/withdrawals?userId=${encodeURIComponent(userId)}` : '/withdrawals';
}
