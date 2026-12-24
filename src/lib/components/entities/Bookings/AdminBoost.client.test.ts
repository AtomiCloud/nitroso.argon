// @vitest-environment jsdom
/**
 * An admin's two boost buttons on a customer's booking, and the line saying who boosted it. The booking card itself is
 * mounted too, to show that a customer gets neither.
 */
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi, type Mock } from 'vitest';
import { tick } from 'svelte';
import { waitLocale } from 'svelte-i18n';

/* eslint-disable @typescript-eslint/no-explicit-any */
type Fn = Mock<any[], any>;
const m = vi.hoisted(() => ({
  roles: ['admin'] as string[],
  giftInfo: null as unknown as Fn,
  gift: null as unknown as Fn,
  paidInfo: null as unknown as Fn,
  paid: null as unknown as Fn,
  queue: null as unknown as Fn,
  boost: null as unknown as Fn,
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
          data: { locale: 'en', session: { roles: m.roles }, user: { principal: { id: 'customer-1' } } },
        }).subscribe(run),
    },
    navigating: readable(null),
    updated: readable(false),
  };
});
vi.mock('$app/navigation', () => ({ invalidateAll: vi.fn(() => Promise.resolve()) }));
vi.mock('svelte-sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock('../../../../store', async () => {
  const { readable } = await import('svelte/store');
  const known: Record<string, (...a: unknown[]) => unknown> = {
    vBookingPrioritizeFreeDetail: (...a) => m.giftInfo(...a),
    vBookingPrioritizeFreeCreate: (...a) => m.gift(...a),
    vBookingPriorityEligibilityDetail2: (...a) => m.paidInfo(...a),
    vBookingPrioritizeCreate: (...a) => m.paid(...a),
    vBookingQueueDetail: (...a) => m.queue(...a),
    vBookingBoostDetail: (...a) => m.boost(...a),
    vUserDetail2: () => Promise.resolve({ data: { principal: { username: 'jamie' } } }),
  };
  // whatever else the booking card reads is not on this server
  const api = new Proxy(known, { get: (t, k: string) => t[k] ?? (() => Promise.reject(problem(404))) });
  return { api: readable(api) };
});

import en from '$lib/i18n/locales/en.json';
const { default: AdminBoost } = await import('./AdminBoost.svelte');
const { default: Booking } = await import('./Booking.svelte');
const { default: BoostedBy } = await import('./BoostedBy.svelte');
const { toast } = await import('svelte-sonner');
const { invalidateAll } = await import('$app/navigation');

type Comp = { $destroy(): void };
const mounted: Comp[] = [];
const mount = async (component: unknown, props: Record<string, unknown>) => {
  mounted.push(
    new (component as new (o: { target: Element; props: unknown }) => Comp)({ target: document.body, props }),
  );
  await flush();
};
const flush = async () => {
  for (let i = 0; i < 5; i++) await new Promise(r => setTimeout(r, 0));
  await tick();
};
const q = (id: string) => document.querySelector<HTMLButtonElement>(`[data-testid="${id}"]`);
const text = (id: string) => q(id)?.textContent?.replace(/\s+/g, ' ').trim();
const ok = (data: unknown): any => ({ ok: true, status: 200, data, error: null });
function problem(status: number, detail = 'no'): any {
  return { ok: false, status, data: null, error: { title: 't', status, type: 'x', detail } };
}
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
    passenger: {
      fullName: 'Test Passenger',
      gender: 'M',
      passportExpiry: '01-01-2035',
      passportNumber: 'P0000000',
    },
    ...over,
  }) as any;

beforeAll(async () => {
  await waitLocale('en');
});
beforeEach(() => {
  m.roles = ['admin'];
  m.giftInfo = vi.fn().mockResolvedValue(ok({ eligible: true, fee: 0, free: true, slotCap: 5, slotsLeft: 3 }));
  m.gift = vi.fn().mockResolvedValue(ok(booking({ priority: true })));
  m.paidInfo = vi.fn().mockResolvedValue(ok({ eligible: true, fee: 10, free: false, slotCap: 5, slotsLeft: 3 }));
  m.paid = vi.fn().mockResolvedValue(ok(booking({ priority: true })));
  m.queue = vi.fn().mockResolvedValue(ok({ position: 9, total: 12, priorityTotal: 2, normalTotal: 10 }));
  m.boost = vi
    .fn()
    .mockResolvedValue(
      ok({ bookingId: 'b-1', free: true, fee: null, grantedBy: 'admin-77', boostedAt: '2026-12-24T03:00:00Z' }),
    );
  vi.mocked(toast.success).mockClear();
  vi.mocked(toast.error).mockClear();
  vi.mocked(invalidateAll).mockClear();
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
  while (mounted.length) mounted.pop()!.$destroy();
  document.body.innerHTML = '';
  vi.restoreAllMocks();
});

describe('the two buttons', () => {
  it('says which one the customer pays for', async () => {
    await mount(AdminBoost, { booking: booking() });
    expect(text('admin-boost-free')).toBe('Boost for free');
    expect(text('admin-boost-paid')).toBe('Boost, customer pays S$10');
  });

  it('keeps the gift when the customer may not buy a boost', async () => {
    m.paidInfo.mockResolvedValue(ok({ eligible: false, fee: null, free: false }));
    await mount(AdminBoost, { booking: booking() });
    expect(q('admin-boost-free')).not.toBeNull();
    expect(q('admin-boost-paid')).toBeNull();
  });

  it('leaves only the paid one on a zinc without gifts', async () => {
    m.giftInfo.mockRejectedValue(problem(404));
    await mount(AdminBoost, { booking: booking() });
    expect(q('admin-boost-free')).toBeNull();
    expect(q('admin-boost-paid')).not.toBeNull();
  });

  it('gives the reason instead when the slots are gone', async () => {
    m.giftInfo.mockResolvedValue(ok({ eligible: false, fee: 0, free: true, slotCap: 5, slotsLeft: 0 }));
    await mount(AdminBoost, { booking: booking() });
    expect(q('admin-boost-free')).toBeNull();
    expect(q('admin-boost-paid')).toBeNull();
    expect(text('admin-boost-full')).toContain('all 5 priority slots');
  });

  it.each([{ status: 'Buying' }, { status: 'Completed' }, { priority: true }])('asks nothing for %o', async over => {
    await mount(AdminBoost, { booking: booking(over) });
    expect(m.giftInfo).not.toHaveBeenCalled();
    expect(q('admin-boost-free')).toBeNull();
  });
});

describe('giving a boost', () => {
  const open = async (id: string) => {
    q(id)!.click();
    await flush();
  };

  it('says it overtakes others, how many, the slots left and that the customer pays nothing', async () => {
    await mount(AdminBoost, { booking: booking() });
    await open('admin-boost-free');
    const t = text('admin-boost-dialog')!;
    expect(t).toContain(en.bookingActions.adminBoost.moves);
    expect(t).toContain('Right now it overtakes 6 bookings.');
    expect(t).toContain('The customer pays nothing.');
    expect(t).toContain('3 of 5 priority slots left');
    expect(m.gift).not.toHaveBeenCalled();
  });

  it('sends one gift for two quick clicks, never the paid boost, and reads the page again', async () => {
    let answer!: (v: unknown) => void;
    m.gift.mockReturnValue(new Promise(r => (answer = r)));
    await mount(AdminBoost, { booking: booking() });
    await open('admin-boost-free');
    const confirm = q('admin-boost-confirm')!;
    confirm.click();
    confirm.click();
    await flush();
    expect(q('admin-boost-confirm')!.disabled).toBe(true);
    answer(ok(booking({ priority: true })));
    await flush();

    expect(m.gift.mock.calls).toEqual([['b-1', '1']]);
    expect(m.paid).not.toHaveBeenCalled();
    expect(toast.success).toHaveBeenCalledWith('Boosted. The customer paid nothing.');
    expect(invalidateAll).toHaveBeenCalledTimes(1);
    expect(q('admin-boost-free')).toBeNull();
  });

  it('charges the customer only from the paid dialog', async () => {
    await mount(AdminBoost, { booking: booking() });
    await open('admin-boost-paid');
    expect(text('admin-boost-dialog')).toMatch(/S\$10 is taken from the customer's wallet now/);
    q('admin-boost-confirm')!.click();
    await flush();
    expect(m.paid.mock.calls).toEqual([['b-1', '1', { userId: 'customer-1' }]]);
    expect(m.gift).not.toHaveBeenCalled();
  });

  it("shows zinc's refusal and reads the page again", async () => {
    m.gift.mockRejectedValue(problem(400, 'already priority'));
    await mount(AdminBoost, { booking: booking() });
    await open('admin-boost-free');
    q('admin-boost-confirm')!.click();
    await flush();
    expect(toast.error).toHaveBeenCalledWith('already priority');
    expect(invalidateAll).toHaveBeenCalledTimes(1);
  });

  it('keeps the price it showed when the numbers cannot be read again', async () => {
    await mount(AdminBoost, { booking: booking() });
    m.paidInfo.mockRejectedValue(problem(500));
    await open('admin-boost-paid');
    expect(text('admin-boost-dialog')).toContain('S$10 is taken');
    expect(q('admin-boost-confirm')!.disabled).toBe(false);
  });

  it('cannot be confirmed, or priced at S$0, once the customer may no longer buy a boost', async () => {
    await mount(AdminBoost, { booking: booking() });
    m.paidInfo.mockResolvedValue(ok({ eligible: false, fee: null, free: false }));
    await open('admin-boost-paid');
    expect(text('admin-boost-dialog')).toContain('S$10 is taken');
    expect(q('admin-boost-confirm')!.disabled).toBe(true);
  });

  it('cannot be confirmed once the last slot went while the page was open', async () => {
    await mount(AdminBoost, { booking: booking() });
    m.giftInfo.mockResolvedValue(ok({ eligible: false, fee: 0, free: true, slotCap: 5, slotsLeft: 0 }));
    await open('admin-boost-free');
    expect(q('admin-boost-confirm')!.disabled).toBe(true);
    expect(text('admin-boost-slots')).toContain('0 of 5');
  });
});

describe('who boosted it', () => {
  it.each([
    [{ free: true, grantedBy: 'admin-77' }, 'Boosted for free by @jamie'],
    [{ free: false, grantedBy: 'admin-77' }, "Boosted at the customer's cost by @jamie"],
    [{ free: false, grantedBy: null }, 'Boosted by the customer, paid'],
    [{ free: true, grantedBy: null }, 'Boosted by the customer, free'],
  ])('%o', async (over, line) => {
    m.boost.mockResolvedValue(ok({ bookingId: 'b-1', fee: null, boostedAt: '2026-12-24T03:00:00Z', ...over }));
    await mount(BoostedBy, { bookingId: 'b-1' });
    expect(text('boosted-by')!.replace(/\u00a0/g, ' ')).toContain(line);
    expect(text('boosted-by')).toMatch(/2026/);
  });

  it('shows nothing when zinc cannot say', async () => {
    m.boost.mockRejectedValue(problem(404));
    await mount(BoostedBy, { bookingId: 'b-1' });
    expect(q('boosted-by')).toBeNull();
  });
});

describe('the booking card', () => {
  const card = (over = {}) => mount(Booking, { booking: { principal: booking(over), user: { id: 'customer-1' } } });

  it('gives an admin both buttons', async () => {
    await card();
    expect(q('admin-boost-free')).not.toBeNull();
    expect(q('admin-boost-paid')).not.toBeNull();
  });

  it('tells an admin who boosted a priority booking', async () => {
    await card({ priority: true });
    expect(q('boosted-by')).not.toBeNull();
  });

  it('gives a customer the upgrade they always had, and never asks the admin routes', async () => {
    m.roles = [];
    await card();
    expect(document.body.textContent).toContain('Upgrade to priority');
    expect(q('admin-boost-free')).toBeNull();
    await card({ priority: true });
    expect(q('boosted-by')).toBeNull();
    expect([m.giftInfo.mock.calls.length, m.boost.mock.calls.length]).toEqual([0, 0]);
  });
});
