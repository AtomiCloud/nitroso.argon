import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * On some browsers the DEVICE time zone cannot be read: `new Intl.DateTimeFormat()` itself throws (#482). The date
 * library asks for that device zone on every conversion, even with an explicit zone, so the Singapore clock threw too,
 * and with it the purchase page load, /schedules, partners, pnl, stats and analysis.
 *
 * Here that failure is reproduced: the default-zone constructor throws, and every call of it is counted.
 */
const state = vi.hoisted(() => ({ failing: true, deviceZoneReads: 0 }));
const api = vi.hoisted(() => ({
  vScheduleDetail: vi.fn(),
  vTimingDetail: vi.fn(),
  vBookingCountsDetail2: vi.fn(),
  vCostSummaryBatchDetail: vi.fn(),
  vPassengerDetail: vi.fn(),
  vCostSummaryDetail: vi.fn(),
  vBookingPriorityEligibilityDetail: vi.fn(),
  vBookingDetail: vi.fn(),
}));

// the two page loads read their data through the API store, which only exists inside the app
vi.mock('../../store', () => ({ NewApi: () => api }));
vi.mock('$app/stores', async () => {
  const { readable } = await import('svelte/store');
  return { page: readable({ data: { locale: 'en' } }), navigating: readable(null), updated: readable(false) };
});
vi.mock('$app/environment', () => ({ browser: false }));

const NativeFormatter = Intl.DateTimeFormat;
/** the device zone cannot be read: `new Intl.DateTimeFormat()` (no arguments) throws; an explicit zone still works */
function breakDeviceZone(): void {
  vi.spyOn(Intl, 'DateTimeFormat').mockImplementation(function (
    locales?: string | string[],
    options?: Intl.DateTimeFormatOptions,
  ) {
    if (locales == null && options == null) {
      state.deviceZoneReads++;
      if (state.failing) throw new Error('detection failed');
    }
    return new NativeFormatter(locales, options);
  });
}

const ok = <T>(data: T) => ({ ok: true, status: 200, data });
const event = (path: string, query: Record<string, string>, data: Record<string, unknown>) => ({
  parent: () => Promise.resolve(data),
  url: new URL(`https://argon.test${path}?${new URLSearchParams(query)}`),
  fetch: vi.fn(),
  depends: vi.fn(),
});
type Load = (e: ReturnType<typeof event>) => Promise<unknown>;

/**
 * Fresh copies of the clock, the date library and (only where a test needs it) a page load. The library remembers the
 * device zone after reading it once, so a test that read it would hide the failure from every later one: nothing is
 * shared between tests. A page is loaded by the tests of that page alone: the pages are the heavy part.
 */
async function freshClock() {
  vi.resetModules();
  return { clock: await import('./singapore'), library: await import('@internationalized/date') };
}
async function freshPurchase() {
  vi.resetModules();
  const load = (await import('../../routes/bookings/purchase/+page')).load as unknown as Load;
  return {
    runPurchase: (query: Record<string, string>) =>
      load(event('/bookings/purchase', query, { session: {}, locale: 'en', user: { principal: { id: 'u1' } } })),
  };
}
async function freshSchedules() {
  vi.resetModules();
  const load = (await import('../../routes/schedules/+page')).load as unknown as Load;
  const clock = await import('./singapore'); // the same fresh copy the page reads
  return {
    clock,
    runSchedules: (query: Record<string, string> = {}) =>
      load(event('/schedules', query, { session: {}, locale: 'en' })),
  };
}

beforeEach(() => {
  state.deviceZoneReads = 0;
  state.failing = true;
  breakDeviceZone();
  for (const fn of Object.values(api)) fn.mockReset();
});
afterEach(() => {
  vi.restoreAllMocks();
});

/**
 * A page load evaluates a large module graph: about a second alone, several seconds in a full run on a busy box. At
 * vitest's default 5 s these tests went red in such a run.
 */
const PAGE_LOAD_TIMEOUT = 30_000;

describe('the Singapore clock when the device time zone cannot be read', () => {
  it('the failure is real: under it the date library itself cannot convert, even for an explicit zone', async () => {
    const { library } = await freshClock();
    expect(() => library.fromDate(new Date('2026-07-10T02:42:00Z'), 'Asia/Singapore')).toThrow('detection failed');
    expect(() => new library.CalendarDateTime(2026, 7, 10, 13, 42).toDate('Asia/Singapore')).toThrow(
      'detection failed',
    );
    expect(state.deviceZoneReads).toBe(2);
    // it is this failure, not a bad zone: with an explicit zone and no default-zone lookup the same clock reads fine
    expect(
      new NativeFormatter('en-US', { timeZone: 'Asia/Singapore', hour: 'numeric', hourCycle: 'h23' }).format(
        new Date('2026-07-10T02:42:00Z'),
      ),
    ).toBe('10');
  });

  it('singaporeToday still answers with the Singapore day, and never asks for the device zone', async () => {
    const {
      clock: { singaporeToday, toZincDate },
    } = await freshClock();
    // 00:01 on the 10th in Singapore is still the 9th in UTC and in Los Angeles
    expect(toZincDate(singaporeToday(new Date('2026-07-09T16:01:00Z')))).toBe('10-07-2026');
    expect(toZincDate(singaporeToday(new Date('2026-07-10T15:59:59Z')))).toBe('10-07-2026');
    expect(toZincDate(singaporeToday(new Date('2026-07-10T16:00:00Z')))).toBe('11-07-2026');
    expect(singaporeToday(new Date('2026-07-10T02:42:00Z')).toString()).toBe('2026-07-10');
    expect(state.deviceZoneReads).toBe(0);
  });

  it('departureInstant and the booking cutoff still answer, and never ask for the device zone', async () => {
    const {
      clock: { departureInstant, filterTimesAtOrAfterBookingCutoff, parseZincDate },
    } = await freshClock();
    expect(departureInstant(parseZincDate('10-07-2026'), '13:42:00').toISOString()).toBe('2026-07-10T05:42:00.000Z');
    const now = new Date('2026-07-10T02:42:00Z'); // 10:42 in Singapore: the cutoff is 13:42
    expect(
      filterTimesAtOrAfterBookingCutoff(
        '10-07-2026',
        ['08:30:00', '09:45:00', '13:41:59', '13:42:00', '13:45:00', '14:00:00'],
        now,
      ),
    ).toEqual(['13:42:00', '13:45:00', '14:00:00']);
    expect(departureInstant(parseZincDate('10-07-2026'), '13:42:00').getTime()).toBe(now.getTime() + 3 * 3_600_000);
    expect(state.deviceZoneReads).toBe(0);
  });

  it(
    'the purchase page load still sends a departure in the past back to the schedules',
    async () => {
      const { runPurchase } = await freshPurchase();
      const past = runPurchase({ date: '01-01-2020', time: '08:30:00', direction: 'WToJ' });
      await expect(past).rejects.toMatchObject({ status: 302, location: '/schedules?date=01-01-2020&direction=WToJ' });
      expect(api.vPassengerDetail).not.toHaveBeenCalled();
      expect(state.deviceZoneReads).toBe(0);
    },
    PAGE_LOAD_TIMEOUT,
  );

  it(
    'the purchase page load still loads a departure that can still be bought',
    async () => {
      api.vTimingDetail.mockResolvedValue(ok({ principal: { timings: ['08:30:00'] } }));
      api.vPassengerDetail.mockResolvedValue(ok([{ id: 'p1' }]));
      api.vCostSummaryDetail.mockResolvedValue(ok({ subtotal: 20 }));
      api.vBookingPriorityEligibilityDetail.mockResolvedValue(ok({ eligible: true, fee: 1 }));
      api.vBookingDetail.mockResolvedValue(ok([]));
      const { runPurchase } = await freshPurchase();
      await expect(runPurchase({ date: '01-01-2035', time: '08:30:00', direction: 'WToJ' })).resolves.toEqual({
        result: ['ok', [[{ id: 'p1' }], { subtotal: 20 }]],
        eligibility: { eligible: true, fee: 1 },
        booked: [],
      });
      expect(api.vCostSummaryDetail).toHaveBeenCalledWith('1', {
        Date: '01-01-2035',
        Time: '08:30:00',
        Direction: 'WToJ',
      });
      expect(state.deviceZoneReads).toBe(0);
    },
    PAGE_LOAD_TIMEOUT,
  );

  it(
    'a hand-edited link with a time that is not a time goes back to the schedules; the page load must not fail',
    async () => {
      api.vTimingDetail.mockResolvedValue(ok({ principal: { timings: ['08:30:00', '13:45:00'] } }));
      const { runPurchase } = await freshPurchase();
      // 2035 is after the cutoff, so the clock must answer for such a time as it always did (the start of that day, or
      // the wrapped time of day); the timetable then sends the link back, because no such train runs
      for (const time of ['xx', 'aa:30', '25:00', '08:99', '99999999999:00']) {
        await expect(runPurchase({ date: '01-01-2035', time, direction: 'WToJ' })).rejects.toMatchObject({
          status: 302,
          location: '/schedules?date=01-01-2035&direction=WToJ',
        });
      }
      expect(api.vTimingDetail).toHaveBeenCalledTimes(5);
      expect(api.vCostSummaryDetail).not.toHaveBeenCalled();
      // and on a day in the past the cutoff sends it back before the timetable is read
      await expect(runPurchase({ date: '01-01-2020', time: 'xx', direction: 'WToJ' })).rejects.toMatchObject({
        status: 302,
        location: '/schedules?date=01-01-2020&direction=WToJ',
      });
      expect(api.vTimingDetail).toHaveBeenCalledTimes(5);
      expect(state.deviceZoneReads).toBe(0);
    },
    PAGE_LOAD_TIMEOUT,
  );

  it(
    'the schedules page load still starts from today in Singapore',
    async () => {
      const {
        runSchedules,
        clock: { singaporeToday, toZincDate },
      } = await freshSchedules();
      await expect(runSchedules({ direction: 'WToJ' })).rejects.toMatchObject({
        status: 302,
        location: `/schedules?date=${toZincDate(singaporeToday())}&direction=WToJ`,
      });
      expect(state.deviceZoneReads).toBe(0);
    },
    PAGE_LOAD_TIMEOUT,
  );

  it(
    'the schedules page load still lists the departures of a day that can still be bought, with their prices',
    async () => {
      api.vScheduleDetail.mockResolvedValue(ok({ confirmed: false }));
      api.vTimingDetail.mockResolvedValue(ok({ principal: { timings: ['08:30:00', '13:45:00'] } }));
      api.vBookingCountsDetail2.mockResolvedValue(
        ok([
          { time: '08:30:00', ticketsNeeded: 3, priority: 1, normal: 2 },
          { time: '13:45:00', ticketsNeeded: 5 },
        ]),
      );
      const prices = [
        { time: '08:30:00', subtotal: 20 },
        { time: '13:45:00', subtotal: 21 },
      ];
      api.vCostSummaryBatchDetail.mockResolvedValue(ok(prices));
      const { runSchedules } = await freshSchedules();
      const out = await runSchedules({ date: '01-01-2035', direction: 'WToJ' });
      expect(out).toEqual({
        result: [
          'ok',
          {
            '08:30:00': { total: 3, priority: 1, normal: 2 },
            '13:45:00': { total: 5, priority: null, normal: null },
          },
        ],
        slotSummaries: prices,
        slotPricingFailed: false,
        release: { directionAwaiting: true, awaitingTimes: ['08:30:00', '13:45:00'], notSold: [] },
      });
      expect(api.vScheduleDetail).toHaveBeenCalledWith('01-01-2035', '1');
      expect(api.vCostSummaryBatchDetail).toHaveBeenCalledWith('1', {
        Date: '01-01-2035',
        Direction: 'WToJ',
        Times: '08:30:00,13:45:00',
      });
      expect(state.deviceZoneReads).toBe(0);
    },
    PAGE_LOAD_TIMEOUT,
  );
});
