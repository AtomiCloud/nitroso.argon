import { beforeEach, describe, expect, it, vi } from 'vitest';
const request = vi.hoisted(() => vi.fn());
vi.mock('../../store', () => ({ NewApi: () => ({ vBookingDetail: request }) }));
vi.mock('$lib/i18n', () => ({ loadError: async () => 'Could not load bookings' }));
import { load } from './+page';
import { setTypedFilters } from '$lib/typed-filters';
import { ACTIVE_BOOKING_STATUSES } from '$lib/components/entities/Bookings/active-bookings';
const run = (query: string) =>
  load({
    parent: async () => ({ session: {}, locale: 'en' }),
    url: new URL(`https://example.test/bookings?${query}`),
    fetch: vi.fn(),
    depends: vi.fn(),
  } as unknown as Parameters<typeof load>[0]);
const row = (id: string, status: string, date = '01-01-2027', time = '10:00') => ({
  id,
  status,
  date,
  time,
  createdAt: '2026-12-20T00:00:00Z',
});
beforeEach(() => {
  request.mockReset();
  setTypedFilters({ passengerName: '' });
});

describe('active bookings from the wallet reserve link', () => {
  it('reads every normal reserve-holding status, including Recovering and manual intervention, scoped to the user', async () => {
    request.mockImplementation(async (_version, q) => ({ ok: true, data: [row(q.Status, q.Status)] }));
    const result = await run('userId=u&active=true');
    expect(result.result[0]).toBe('ok');
    expect(result.activeTotal).toBe(4);
    expect(result.sortBy).toBe('Timing');
    expect(request).toHaveBeenCalledTimes(4);
    for (const Status of ACTIVE_BOOKING_STATUSES)
      expect(request).toHaveBeenCalledWith(
        '1',
        expect.objectContaining({ UserId: 'u', Status, SortBy: 'Timing', Limit: 100, Skip: 0 }),
      );
  });
  it('deduplicates a Pending→Buying transition and sorts by soonest travel across date boundaries', async () => {
    const fresh = row('moving', 'Buying', '31-12-2026', '09:00');
    request.mockImplementation(async (_version, q) => ({
      ok: true,
      data:
        q.Status === 'Pending'
          ? [row('moving', 'Pending', '31-12-2026', '09:00'), row('later', 'Pending', '02-01-2027', '08:00')]
          : q.Status === 'Buying'
            ? [fresh, row('earliest', 'Buying', '31-12-2026', '08:00')]
            : [],
    }));
    const result = await run('userId=u&active=true');
    expect(result.activeTotal).toBe(3);
    expect(result.result).toEqual([
      'ok',
      [row('earliest', 'Buying', '31-12-2026', '08:00'), fresh, row('later', 'Pending', '02-01-2027', '08:00')],
    ]);
  });
  it('keeps the money-holding Buying row on page one despite later completed history, and pages the merged result', async () => {
    const pending = Array.from({ length: 25 }, (_, i) => row(`pending-${i}`, 'Pending'));
    const buying = row('buying', 'Buying', '31-12-2026', '08:00');
    request.mockImplementation(async (_version, q) => ({
      ok: true,
      data:
        q.Status === 'Pending'
          ? pending
          : q.Status === 'Buying'
            ? [buying]
            : q.Status === 'Completed'
              ? Array.from({ length: 20 }, (_, i) => row(`completed-${i}`, 'Completed'))
              : [],
    }));
    const first = await run('userId=u&active=true');
    expect(first.result[0] === 'ok' && first.result[1][0]).toEqual(buying);
    expect(first.result[1]).toHaveLength(20);
    expect(first.activeTotal).toBe(26);
    expect(first.hasMore).toBe(true);
    const second = await run('userId=u&active=true&page=2');
    expect(second.result[1]).toHaveLength(6);
    expect(second.hasMore).toBe(false);
    expect(request.mock.calls.every(([, q]) => q.Status !== 'Completed')).toBe(true);
  });
  it('chunks long status buckets before merging and preserves the other search filters', async () => {
    const full = Array.from({ length: 100 }, (_, i) => row(`p-${i}`, 'Pending'));
    request.mockImplementation(async (_version, q) => ({
      ok: true,
      data: q.Status === 'Pending' ? (q.Skip === 0 ? full : [row('last', 'Pending')]) : [],
    }));
    setTypedFilters({ passengerName: 'Lee' });
    const result = await run('userId=u&active=true&direction=WToJ');
    expect(result.activeTotal).toBe(101);
    expect(request).toHaveBeenCalledTimes(5);
    expect(request).toHaveBeenCalledWith(
      '1',
      expect.objectContaining({ UserId: 'u', Direction: 'WToJ', PassengerName: 'Lee', Status: 'Pending', Skip: 100 }),
    );
  });
  it('reports a failed status read rather than showing an incomplete set as complete', async () => {
    request
      .mockResolvedValueOnce({ ok: true, data: [row('pending', 'Pending')] })
      .mockRejectedValueOnce(new Error('offline'));
    const result = await run('active=true');
    expect(result.result[0]).toBe('err');
    expect(result.activeTotal).toBeNull();
  });
  it('preserves the regular single-status server pagination', async () => {
    request.mockResolvedValue({ ok: true, data: [row('completed', 'Completed')] });
    const result = await run('userId=u&status=Completed&page=2&sortBy=BuyTime');
    expect(request).toHaveBeenCalledTimes(1);
    expect(request).toHaveBeenCalledWith(
      '1',
      expect.objectContaining({ Status: 'Completed', Limit: 20, Skip: 20, SortBy: 'BuyTime' }),
    );
    expect(result.activeTotal).toBeNull();
    expect(result.page).toBe(2);
  });
});
