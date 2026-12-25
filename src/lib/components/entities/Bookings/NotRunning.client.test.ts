// @vitest-environment jsdom
/**
 * What a waiting booking says when KTMB does not list its train, on the real booking card and the real list page, and
 * the admins' list of such bookings.
 */
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi, type Mock } from 'vitest';
import { tick } from 'svelte';
import { waitLocale } from 'svelte-i18n';

/* eslint-disable @typescript-eslint/no-explicit-any */
type Fn = Mock<any[], any>;
const m = vi.hoisted(() => ({
  url: '',
  roles: [] as string[],
  schedule: null as unknown as Fn,
  timing: null as unknown as Fn,
  notRunning: null as unknown as Fn,
}));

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
          data: { locale: 'en', session: { roles: m.roles }, user: { principal: { id: 'customer-1' } } },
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
// the loader's animation needs a canvas
vi.mock('lottie-web', () => ({ loadAnimation: vi.fn(() => ({ setSpeed: vi.fn(), destroy: vi.fn() })) }));
vi.mock('svelte-sonner', () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }));
vi.mock('../../../../store', async () => {
  const { readable, writable } = await import('svelte/store');
  const known: Record<string, (...a: unknown[]) => unknown> = {
    vScheduleRangeDetail: (...a) => m.schedule(...a),
    vTimingDetail: (...a) => m.timing(...a),
    vBookingNotRunningDetail: (...a) => m.notRunning(...a),
  };
  // whatever else the pages read is not on this server
  const api = new Proxy(known, { get: (t, k: string) => t[k] ?? (() => Promise.reject(problem(404))) });
  return { api: readable(api), problem: writable(null) };
});

import en from '$lib/i18n/locales/en.json';
const { default: Booking } = await import('./Booking.svelte');
const { default: BookingRow } = await import('./BookingRow.svelte');
const { default: NotRunningBookings } = await import('./NotRunningBookings.svelte');
const { default: BookingsPage } = await import('../../../../routes/bookings/+page.svelte');
const { default: PurchasePage } = await import('../../../../routes/bookings/purchase/+page.svelte');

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
const said = (el: Element | undefined = document.body) => el?.textContent?.replace(/\s+/g, ' ') ?? '';
const ok = (data: unknown): any => ({ ok: true, status: 200, data, error: null });
function problem(status: number): any {
  return { ok: false, status, data: null, error: { title: 't', status, type: 'x', detail: 'no' } };
}

const timings = ['05:00:00', '08:30:00', '20:15:00'];
const day = (over: Record<string, unknown> = {}) => ({
  date: '20-01-2027',
  confirmed: true,
  jToWExcluded: ['08:30:00'],
  wToJExcluded: [] as string[],
  ...over,
});
const booking = (over: Record<string, unknown> = {}) =>
  ({
    id: 'b-1',
    userId: 'customer-1',
    status: 'Pending',
    priority: false,
    date: '20-01-2027',
    time: '08:30:00',
    direction: 'JToW',
    createdAt: '2026-12-20T03:00:00Z',
    passenger: { fullName: 'Test Passenger', gender: 'M', passportExpiry: '01-01-2035', passportNumber: 'P0000000' },
    ...over,
  }) as any;
const waitingWords = en.bookings.release.badge;
const words = en.bookings.release.notRunning;

beforeAll(async () => {
  await waitLocale('en');
});
beforeEach(() => {
  m.url = 'http://localhost/bookings';
  m.roles = [];
  m.schedule = vi.fn().mockResolvedValue(ok([day()]));
  m.timing = vi.fn(async (direction: string) => ok({ principal: { direction, timings } }));
  m.notRunning = vi.fn().mockRejectedValue(problem(404));
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
  while (mounted.length) mounted.pop()!.$destroy();
  document.body.innerHTML = '';
  vi.restoreAllMocks();
});

it('offers both choices in plain words', () => {
  expect(words).toBe(
    'KTMB does not list this train on this date. If KTMB adds it, we will try to buy your ticket. You can also cancel for a full refund.',
  );
});

describe('the booking card', () => {
  const card = (over: Record<string, unknown> = {}) => mount(Booking, { booking: { principal: booking(over) } });

  it('says KTMB does not list the train instead of "waiting for release"', async () => {
    await card();
    expect(said(all('not-running')[0])).toContain(words);
    expect(said()).not.toContain(waitingWords);
    // cancelling stays the customer's own choice
    expect(said()).toContain(en.actions.cancel);
  });

  it('still says "waiting for release" while no train that day is open', async () => {
    m.schedule.mockResolvedValue(ok([day({ jToWExcluded: timings })]));
    await card();
    expect(said()).toContain(waitingWords);
    expect(all('not-running')).toEqual([]);
  });

  it('says neither for a train KTMB lists', async () => {
    m.schedule.mockResolvedValue(ok([day({ jToWExcluded: [] })]));
    await card();
    expect(said()).not.toContain(waitingWords);
    expect(all('not-running')).toEqual([]);
  });

  it('says neither when the timetable cannot be read', async () => {
    m.timing = vi.fn().mockRejectedValue(problem(500));
    await card();
    expect(said()).not.toContain(waitingWords);
    expect(all('not-running')).toEqual([]);
  });
});

describe('the bookings page', () => {
  const list = (bookings: unknown[]) =>
    mount(BookingsPage, {
      data: { result: ['ok', bookings], page: 1, sortBy: '', hasMore: false, activeTotal: null },
    });

  it('labels each row on its own, with one schedule read and one read per timetable', async () => {
    m.schedule.mockResolvedValue(
      ok([day(), day({ date: '01-06-2027', jToWExcluded: timings, wToJExcluded: timings })]),
    );
    await list([
      booking(),
      booking({ id: 'b-2', time: '05:00:00' }),
      booking({ id: 'b-3', date: '01-06-2027' }),
      booking({ id: 'b-4', status: 'Completed' }),
    ]);
    expect(all('not-running').length).toBe(1);
    expect(said().split(waitingWords).length - 1).toBe(1);
    expect(m.schedule).toHaveBeenCalledTimes(1);
    expect(m.timing).toHaveBeenCalledTimes(2);
  });

  it('asks for the admin list only when the viewer is an admin', async () => {
    await list([booking()]);
    expect(m.notRunning).not.toHaveBeenCalled();
    m.roles = ['admin'];
    await list([booking()]);
    expect(m.notRunning).toHaveBeenCalledTimes(1);
  });
});

describe('the purchase page', () => {
  beforeEach(() => {
    m.url += '/purchase?date=20-01-2027&time=08:30:00&direction=JToW';
  });
  const buy = () =>
    mount(PurchasePage, {
      data: { result: ['err', [{ status: 500 }]], eligibility: { eligible: false, fee: null }, booked: [] },
    });
  const promise = en.bookings.release.noticeBody;
  const buyButtons = () =>
    [...document.querySelectorAll('button')].filter(b => said(b).trim() === en.bookingActions.purchase.trigger);

  it('has no buy button for a train KTMB does not list, and one for the others', async () => {
    const data: Record<string, unknown> = {
      result: [
        'ok',
        [[], { baseCost: 20, subtotal: 20, final: 20, policyLines: [] as string[], discounts: [] as string[] }],
      ],
      eligibility: { eligible: false, fee: null as number | null },
      booked: [] as string[],
    };
    await mount(PurchasePage, { data });
    expect(all('not-running')).toHaveLength(1);
    expect(buyButtons()).toEqual([]);
    mounted.pop()!.$destroy();
    m.schedule.mockResolvedValue(ok([day({ jToWExcluded: [] })]));
    await mount(PurchasePage, { data });
    expect(all('not-running')).toEqual([]);
    expect(buyButtons()).toHaveLength(1);
  });

  it('does not promise to buy a train KTMB does not list, and points to the others', async () => {
    await buy();
    expect(said(all('not-running')[0])).toContain(en.bookings.release.notRunningTitle);
    expect(all('not-running')[0].querySelector('a')?.getAttribute('href')).toBe(
      '/schedules?date=20-01-2027&direction=JToW',
    );
    expect(said()).not.toContain(promise);
  });

  it('keeps the pre-order notice for a date that is not released', async () => {
    m.schedule.mockResolvedValue(ok([]));
    await buy();
    expect(said()).toContain(promise);
    expect(all('not-running')).toEqual([]);
  });

  it('shows neither for a train KTMB lists', async () => {
    m.schedule.mockResolvedValue(ok([day({ jToWExcluded: [] })]));
    await buy();
    expect(said()).not.toContain(promise);
    expect(all('not-running')).toEqual([]);
  });
});

describe('a booking refunded because KTMB does not list its train', () => {
  const gone = { status: 'Refunded', endReason: 'not_running', completedAt: '2026-12-24T03:00:00Z' };
  const why = en.bookings.release.notRunningRefunded;

  it('says why, on its page and in the list', async () => {
    await mount(Booking, { booking: { principal: booking(gone), user: null } });
    expect(all('not-running').map(e => said(e).trim())).toEqual([why]);
    await mount(BookingRow, { b: booking(gone) });
    expect(all('not-running').length).toBe(2);
    expect(said(all('not-running')[1])).toContain(why);
  });

  it('says the same when KTMB never runs that time on that weekday', async () => {
    const principal = booking({ ...gone, endReason: 'not_running_weekly' });
    await mount(Booking, { booking: { principal, user: null } });
    await mount(BookingRow, { b: principal });
    expect(all('not-running').map(e => said(e).trim())).toEqual([why, why]);
  });

  it('says nothing of the kind for any other refund', async () => {
    await mount(Booking, { booking: { principal: booking({ ...gone, endReason: null }), user: null } });
    await mount(BookingRow, { b: booking({ ...gone, endReason: undefined }) });
    expect(all('not-running')).toEqual([]);
  });
});

describe("the admins' list", () => {
  const item = (id: string, over: Record<string, unknown> = {}) => ({
    id,
    userId: 'customer-1',
    date: '20-01-2027',
    time: '08:30:00',
    direction: 'JToW',
    status: 'Pending',
    createdAt: '2026-12-20T03:00:00Z',
    ...over,
  });

  it('shows the count and links to each booking', async () => {
    m.notRunning.mockResolvedValue(ok({ total: 2, items: [item('b-1'), item('b-2', { status: 'Recovering' })] }));
    await mount(NotRunningBookings);
    expect(said(all('not-running-list')[0])).toContain('2 waiting bookings on trains KTMB does not list');
    expect([...document.querySelectorAll('li a')].map(a => a.getAttribute('href'))).toEqual([
      '/bookings/b-1',
      '/bookings/b-2',
    ]);
    expect(said()).not.toContain('Showing the first');
  });

  it('says when there are more than it shows', async () => {
    m.notRunning.mockResolvedValue(ok({ total: 201, items: [item('b-1')] }));
    await mount(NotRunningBookings);
    expect(said()).toContain('201 waiting bookings');
    expect(said()).toContain('Showing the first 1.');
  });

  const known = {
    missingSince: '2026-12-23T01:00:00Z',
    reads: 5,
    lastReadAt: '2026-12-24T01:00:00Z',
    refundFrom: '2026-12-24T01:00:00Z',
  };

  it.each([
    [true, 'Automatic refund is on.', 'Refunded automatically from'],
    [false, 'Automatic refund is off.', 'Could be refunded from'],
  ])('says since when, how often read and from when (automatic refund: %s)', async (autoRefund, title, from) => {
    m.notRunning.mockResolvedValue(
      ok({
        total: 2,
        autoRefund,
        items: [item('b-1', { state: 'Due', ...known }), item('b-2', { state: 'TooManyMissing', reads: 0 })],
      }),
    );
    await mount(NotRunningBookings);
    expect(said(all('auto-refund')[0])).toBe(title);
    const [due, bad] = all('not-running-state').map(said);
    expect(due).toContain(en.bookings.release.adminState.Due);
    expect(due).toMatch(/Not listed since .*23.*, 5 reads, last .*24/);
    expect(due).toContain(from);
    expect(bad.trim()).toBe(en.bookings.release.adminState.TooManyMissing);
  });

  it('knows a sentence for every state, and shows an unknown one or an older server without it', async () => {
    const states = Object.keys(en.bookings.release.adminState);
    m.notRunning.mockResolvedValue(
      ok({
        total: states.length + 2,
        items: [...states, 'SomethingNew', undefined].map((state, i) => item(`b-${i}`, { state })),
      }),
    );
    await mount(NotRunningBookings);
    expect(all('not-running-state').map(e => said(e).trim())).toEqual(Object.values(en.bookings.release.adminState));
    expect(document.querySelectorAll('li').length).toBe(states.length + 2);
    expect(all('auto-refund')).toEqual([]);
  });

  it('says which trains KTMB never runs on that weekday', async () => {
    const items = [
      item('b-1', { state: 'Due', weekly: true }),
      item('b-2', { state: 'Due', weekly: false }),
      item('b-3'),
    ];
    m.notRunning.mockResolvedValue(ok({ total: 3, items }));
    await mount(NotRunningBookings);
    expect(all('not-running-weekly').map(e => said(e).trim())).toEqual([en.bookings.release.adminWeekly]);
    expect(all('not-running-weekly')[0].closest('a')?.getAttribute('href')).toBe('/bookings/b-1');
  });

  it('says when nobody could be told by email, also with no booking left', async () => {
    m.notRunning.mockResolvedValue(ok({ total: 0, items: [], adminMailNobody: true }));
    await mount(NotRunningBookings);
    expect(all('admin-mail-nobody').map(e => said(e).trim())).toEqual([en.bookings.release.adminMailNobody]);
    expect(all('not-running-list')).toEqual([]);
    m.notRunning.mockResolvedValue(ok({ total: 1, items: [item('b-1')], adminMailNobody: false }));
    await mount(NotRunningBookings);
    expect(all('admin-mail-nobody').length).toBe(1);
    expect(all('not-running-list').length).toBe(1);
  });

  it('shows nothing when there are none, or the server does not have the list yet', async () => {
    m.notRunning.mockResolvedValueOnce(ok({ total: 0, items: [] }));
    await mount(NotRunningBookings);
    await mount(NotRunningBookings);
    expect(m.notRunning).toHaveBeenCalledTimes(2);
    expect(all('not-running-list')).toEqual([]);
  });
});
