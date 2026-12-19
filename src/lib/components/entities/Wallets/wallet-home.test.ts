import { describe, expect, it } from 'vitest';
import { walletTotals, withdrawalsHref } from './wallet-home';

describe('walletTotals', () => {
  it('balance = usable + held for withdrawals + held for bookings, exact in cents', () => {
    expect(walletTotals({ usable: 170, withdrawReserve: 12.5, bookingReserve: 0 })).toEqual({
      total: 182.5,
      usable: 170,
      held: 12.5,
      inBookings: 0,
    });
    expect(walletTotals({ usable: 0.1, withdrawReserve: 0.2, bookingReserve: 0 }).total).toBe(0.3);
    expect(walletTotals({ usable: 1, withdrawReserve: 0, bookingReserve: 4.6 }).total).toBe(5.6);
  });
  it('treats missing numbers as zero', () => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    expect(walletTotals({ usable: undefined as any, withdrawReserve: NaN, bookingReserve: 3 }).total).toBe(3);
  });
});

describe('withdrawalsHref', () => {
  it('goes to the customer’s own withdrawals list', () => {
    expect(withdrawalsHref('u-1')).toBe('/withdrawals?userId=u-1');
    expect(withdrawalsHref(null)).toBe('/withdrawals');
  });
});
