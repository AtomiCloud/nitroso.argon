// @vitest-environment jsdom
/**
 * A date KTMB has not opened yet, on a weekday it does not run the 14:00: zinc names the times it does not sell. The
 * schedule leaves them out and says why; the purchase page does not promise to buy one.
 */
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi, type Mock } from 'vitest';
import { tick } from 'svelte';
import { waitLocale } from 'svelte-i18n';

/* eslint-disable @typescript-eslint/no-explicit-any */
type Fn = Mock<any[], any>;
const m = vi.hoisted(() => ({ url: '', detail: null as unknown as Fn, asked: [] as string[] }));

const timings = ['05:00:00', '14:00:00', '20:15:00'];
const ok = (data: unknown): any => ({ ok: true, status: 200, data, error: null });
function problem(status: number): any {
  return { ok: false, status, data: null, error: { title: 't', status, type: 'x', detail: 'no' } };
}

vi.mock('svelte', async () => {
  const actual = await vi.importActual<typeof import('svelte')>('svelte');
  // @ts-expect-error svelte/internal ships no type declarations
  const client = (await import('svelte/internal')) as unknown as typeof import('svelte');
  return { ...actual, onMount: client.onMount, onDestroy: client.onDestroy };
});
vi.mock('$app/stores', async () => {
  const { readable } = await import('svelte/store');
  return {
    page: {
      subscribe: (run: (v: unknown) => void) =>
        readable({
          url: new URL(m.url),
          data: { locale: 'en', session: { roles: [] }, user: { principal: { id: 'customer-1' } } },
        }).subscribe(run),
    },
    navigating: readable(null),
    updated: readable(false),
  };
});
vi.mock('$app/navigation', () => ({
  invalidateAll: vi.fn(),
  invalidate: vi.fn(),
  goto: vi.fn(),
  afterNavigate: vi.fn(),
  beforeNavigate: vi.fn(),
  preloadCode: vi.fn(() => Promise.resolve()),
}));
vi.mock('lottie-web', () => ({ loadAnimation: vi.fn(() => ({ setSpeed: vi.fn(), destroy: vi.fn() })) }));
vi.mock('svelte-sonner', () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }));
vi.mock('../../store', async () => {
  const { readable, writable } = await import('svelte/store');
  const known: Record<string, (...a: any[]) => unknown> = {
    vScheduleDetail: (...a) => m.detail(...a),
    vScheduleRangeDetail: async () => ok([]),
    vTimingDetail: async (direction: string) => ok({ principal: { direction, timings } }),
    vBookingCountsDetail2: async () => ok([]),
    vCostSummaryBatchDetail: async (_: string, q: { Times: string }) => {
      m.asked.push(...q.Times.split(','));
      return ok([]);
    },
  };
  const api = new Proxy(known, { get: (t, k: string) => t[k] ?? (() => Promise.reject(problem(404))) });
  return { api: readable(api), problem: writable(null), NewApi: () => api };
});

import en from '$lib/i18n/locales/en.json';
import { notSoldTimes } from '$lib/release';
const { load } = await import('./+page');
const { default: SchedulesPage } = await import('./+page.svelte');
const { default: PurchasePage } = await import('../bookings/purchase/+page.svelte');

type Comp = { $destroy(): void };
const mounted: Comp[] = [];
const mount = async (component: unknown, props: Record<string, unknown> = {}) => {
  mounted.push(
    new (component as new (o: { target: Element; props: unknown }) => Comp)({ target: document.body, props }),
  );
  for (let i = 0; i < 10; i++) await new Promise(r => setTimeout(r, 0));
  await tick();
};
const all = (id: string) => [...document.querySelectorAll<HTMLElement>(`[data-testid="${id}"]`)];
const said = (el: Element | undefined = document.body) => el?.textContent?.replace(/\s+/g, ' ').trim() ?? '';

// 17 May 2027 is a Monday
const date = '17-05-2027';
const day = (over: Record<string, unknown> = {}) => ({
  date,
  confirmed: false,
  jToWExcluded: [] as string[],
  wToJExcluded: [] as string[],
  jToWNotSold: ['14:00:00'],
  wToJNotSold: [] as string[],
  ...over,
});
const loaded = (direction = 'JToW') =>
  load({
    parent: async () => ({ session: null as unknown, locale: 'en' }),
    url: new URL(`http://localhost/schedules?date=${date}&direction=${direction}`),
    fetch,
    depends: () => {},
  } as any) as Promise<any>;

beforeAll(async () => {
  await waitLocale('en');
});
beforeEach(() => {
  // the page only offers days to come; the timers stay real
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2027-01-15T03:00:00Z') });
  m.url = `http://localhost/schedules?date=${date}&direction=JToW`;
  m.detail = vi.fn().mockResolvedValue(ok(day()));
  m.asked = [];
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
  while (mounted.length) mounted.pop()!.$destroy();
  document.body.innerHTML = '';
  vi.restoreAllMocks();
  vi.useRealTimers();
});

it('reads the times of the asked direction only, and none from an older zinc', () => {
  expect(notSoldTimes(day(), 'JToW')).toEqual(['14:00:00']);
  expect(notSoldTimes(day(), 'WToJ')).toEqual([]);
  expect(notSoldTimes(day({ jToWNotSold: undefined }), 'JToW')).toEqual([]);
  expect(notSoldTimes(day({ jToWNotSold: null }), 'JToW')).toEqual([]);
  expect(notSoldTimes(null, 'JToW')).toEqual([]);
});

describe('the schedule', () => {
  it('leaves the time out, asks no price for it, and still offers the others as pre-orders', async () => {
    const r = await loaded();
    expect(Object.keys(r.result[1])).toEqual(['05:00:00', '20:15:00']);
    expect(m.asked).toEqual(['05:00:00', '20:15:00']);
    expect(r.release).toEqual({
      directionAwaiting: true,
      awaitingTimes: ['05:00:00', '20:15:00'],
      notSold: ['14:00:00'],
    });
  });

  it('shows everything the other way, and when zinc names nothing', async () => {
    expect(Object.keys((await loaded('WToJ')).result[1])).toEqual(timings);
    m.detail.mockResolvedValue(ok(day({ jToWNotSold: null })));
    const r = await loaded();
    expect(Object.keys(r.result[1])).toEqual(timings);
    expect(r.release.notSold).toEqual([]);
  });

  it('says why in one line, and only then', async () => {
    await mount(SchedulesPage, { data: await loaded() });
    expect(all('not-sold').map(e => said(e))).toHaveLength(1);
    expect(said(all('not-sold')[0])).toMatch(
      /^Not for sale: KTMB does not run (2:00\sPM|14:00) on this weekday \(Monday\)\.$/i,
    );
    m.detail.mockResolvedValue(ok(day({ jToWNotSold: [] })));
    await mount(SchedulesPage, { data: await loaded() });
    expect(all('not-sold')).toHaveLength(1);
  });
});

describe('the purchase page', () => {
  const buy = async (time: string, result: unknown = ['err', [{ status: 500 }]]) => {
    m.url = `http://localhost/bookings/purchase?date=${date}&time=${time}&direction=JToW`;
    await mount(PurchasePage, { data: { result, eligibility: { eligible: false, fee: null }, booked: [] } });
  };
  const priced: unknown = [
    'ok',
    [[], { baseCost: 20, subtotal: 20, final: 20, policyLines: [] as string[], discounts: [] as string[] }],
  ];
  const buyButtons = () =>
    [...document.querySelectorAll('button')].filter(b => said(b) === en.bookingActions.purchase.trigger);

  it('has no buy button for it, and one for the others', async () => {
    await buy('14:00:00', priced);
    expect(buyButtons()).toEqual([]);
    await buy('05:00:00', priced);
    expect(buyButtons()).toHaveLength(1);
  });
  const promise = en.bookings.release.noticeBody;

  it('does not promise to buy a train that is not sold', async () => {
    await buy('14:00:00');
    expect(said(all('not-running')[0])).toContain(en.bookings.release.notSoldTitle);
    expect(said()).not.toContain(promise);
  });

  it('keeps the pre-order notice for the others, and when the day cannot be read', async () => {
    await buy('05:00:00');
    expect(said()).toContain(promise);
    expect(all('not-running')).toEqual([]);
    m.detail.mockRejectedValue(problem(500));
    await buy('14:00:00');
    expect(all('not-running')).toEqual([]);
  });
});
