import { describe, expect, it, vi } from 'vitest';
import type { Api } from '$lib/api/core/Api';
import {
  walletTotals,
  withdrawalsHref,
  openWithdrawalsHref,
  bookingsHref,
  loadOpenWithdrawals,
  OPEN_WITHDRAWAL_STATUSES,
} from './wallet-home';

describe('walletTotals', () => {
  it('keeps usable balance independent of both reserves', () => {
    expect(walletTotals({ usable: 0, withdrawReserve: 25, bookingReserve: 2 })).toEqual({
      usable: 0,
      held: 25,
      inBookings: 2,
    });
    expect(walletTotals({ usable: 0.1, withdrawReserve: 0.2, bookingReserve: 4.6 })).toEqual({
      usable: 0.1,
      held: 0.2,
      inBookings: 4.6,
    });
  });
  it('treats missing or nonfinite numbers as zero', () => {
    expect(
      walletTotals({ usable: undefined as unknown as number, withdrawReserve: NaN, bookingReserve: Infinity }),
    ).toEqual({ usable: 0, held: 0, inBookings: 0 });
  });
});

describe('wallet destinations', () => {
  it('retains the regular withdrawal entry', () => {
    expect(withdrawalsHref('u-1')).toBe('/withdrawals?userId=u-1');
    expect(withdrawalsHref(null)).toBe('/withdrawals');
  });
  it('chooses one status page or a filtered open list', () => {
    expect(openWithdrawalsHref('u&1', [{ id: 'w-1' }])).toBe('/withdrawals/w-1');
    for (const rows of [null, [], [{ id: 'one' }, { id: 'two' }]])
      expect(openWithdrawalsHref('u&1', rows)).toBe('/withdrawals?userId=u%261&inProgress=true');
    expect(openWithdrawalsHref(null, null)).toBe('/withdrawals?inProgress=true');
    // Buying bookings still reserve funds; a Pending-only filter would hide them.
    expect(bookingsHref('u&1')).toBe('/bookings?userId=u%261&active=true');
    expect(bookingsHref(null)).toBe('/bookings?active=true');
  });
  it('counts across every open status, not just the most recent or pending withdrawal', async () => {
    const request = vi.fn(async (_version, query) => ({
      ok: true,
      data: query.Status === 'Pending' ? [] : [{ id: query.Status }],
    }));
    const rows = await loadOpenWithdrawals(
      { vWithdrawalDetail: request } as unknown as Pick<Api, 'vWithdrawalDetail'>,
      'u-1',
    );
    expect(rows).toEqual([{ id: 'Processing' }, { id: 'RequireManualIntervention' }]);
    for (const Status of OPEN_WITHDRAWAL_STATUSES)
      expect(request).toHaveBeenCalledWith('1.0', { UserId: 'u-1', Status, Limit: 2 });
  });
  it('rejects incomplete results so a failed status lookup never suggests a false single withdrawal', async () => {
    const request = vi.fn(async (_version, query) => ({ ok: query.Status !== 'Processing', data: [{ id: 'one' }] }));
    await expect(
      loadOpenWithdrawals({ vWithdrawalDetail: request } as unknown as Pick<Api, 'vWithdrawalDetail'>, 'u'),
    ).rejects.toThrow('Open withdrawals unavailable');
  });
});
