// @vitest-environment jsdom
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { tick } from 'svelte';
import { waitLocale } from 'svelte-i18n';
import html from '../../../../app.html?raw';

vi.mock('$app/stores', async () => {
  const { readable } = await import('svelte/store');
  const url = new URL('https://shop.test/bookings/purchase/success?date=13-01-2027&time=10:00:00&direction=WToJ');
  return {
    page: readable({
      url,
      data: { locale: 'en', user: { principal: { id: 'signed-in-user' }, wallet: { usable: 5 } } },
    }),
    navigating: readable(null),
    updated: readable(false),
  };
});
const goto = vi.hoisted(() => vi.fn());
vi.mock('$app/navigation', () => ({ goto, invalidate: vi.fn(() => Promise.resolve()) }));
vi.mock('svelte-sonner', () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn() } }));
vi.mock('$lib/components/complex/lottie.svelte', async () => import('$lib/components/ui/separator/separator.svelte'));
vi.mock('../../../../store', async () => {
  const { readable } = await import('svelte/store');
  const quote = { baseCost: 10, subtotal: 10, final: 10, quote: '10.00' };
  return {
    api: readable({
      vCostSummaryDetail: () => Promise.resolve({ ok: true, data: quote }),
      vBookingPurchaseCreate: () => Promise.resolve({ ok: true, data: { id: 'booking-1' } }),
    }),
  };
});

import '$lib/i18n';
const { default: Success } = await import('./+page.svelte');
const { default: PurchaseBooking } = await import('$lib/components/entities/Bookings/PurchaseBooking.svelte');
const { lastPurchase } = await import('$lib/components/entities/Bookings/last-purchase');

type Comp = { $destroy(): void };
const mounted: Comp[] = [];
const mount = (component: unknown, props = {}) =>
  mounted.push(
    new (component as new (o: { target: Element; props: unknown }) => Comp)({ target: document.body, props }),
  );
const passenger = { fullName: 'Made Up Person', gender: 'F', passportNumber: 'X0000000', passportExpiry: new Date() };
const values = ['Made', 'X0000000', 'buyer-1'];

beforeAll(async () => {
  await waitLocale('en');
});
afterEach(() => {
  mounted.splice(0).forEach(c => c.$destroy());
  document.body.innerHTML = '';
  lastPurchase.set(null);
  goto.mockClear();
});

describe('purchase confirmation page', () => {
  it('is reached at an address that holds only the trip', async () => {
    mount(PurchaseBooking, {
      ...{ checked: false, passenger, userId: 'buyer-1', date: '13-01-2027', time: '10:00:00', direction: 'WToJ' },
      ...{ taints: { fullName: true }, errors: [], wallet: 100, cost: 10, quote: '10.00' },
    });
    document.querySelector('button')!.click();
    await vi.waitFor(() => expect(document.querySelectorAll('[role=dialog] button').length).toBeGreaterThan(0));
    [...document.querySelectorAll<HTMLButtonElement>('[role=dialog] button')]
      .find(b => b.textContent?.trim() === 'Purchase')!
      .click();
    await vi.waitFor(() => expect(goto).toHaveBeenCalledTimes(1));
    expect(goto).toHaveBeenCalledWith('/bookings/purchase/success?date=13-01-2027&time=10:00:00&direction=WToJ');
  });

  it('still shows who the ticket is for, and links on for the same buyer', async () => {
    lastPurchase.set({ userId: 'buyer-1', name: 'Made Up Person', passport: 'X0000000' });
    mount(Success);
    await tick();
    for (const v of values.slice(0, 2)) expect(document.body.textContent).toContain(v);
    expect(document.querySelector('a[href="/bookings?userId=buyer-1"]')).not.toBeNull();
  });

  it('works without them after a reload', async () => {
    mount(Success);
    await tick();
    expect(document.body.textContent).not.toContain('null');
    expect(document.querySelector('a[href="/bookings?userId=signed-in-user"]')).not.toBeNull();
  });
});

describe('address clean-up in the page head', () => {
  const script = html.match(/<script id="purchase-success-address"[^>]*>([\s\S]*?)<\/script>/)![1];
  // Test-only execution of the actual template against isolated browser interfaces.
  const execute = new Function('location', 'history', 'document', 'addEventListener', script);
  const page = '/bookings/purchase/success';
  const old = '?date=1&time=2&direction=WToJ&userId=buyer-1&name=Made+Up&passport=X0000000';
  const trip = '?date=1&time=2&direction=WToJ';
  const run = (path: string, referrer = '') => {
    const state = { kept: true };
    const location = { href: `https://shop.test${path}` };
    const replaceState = vi.fn((_state, _title, to) => (location.href = to));
    const document = { referrer };
    const listeners: Record<string, () => void> = {};
    execute(location, { state, replaceState }, document, (type: string, f: () => void) => (listeners[type] = f));
    return { location, document, replaceState, state, listeners };
  };

  it.each([page, `${page}/`])('drops everything but the trip on %s', p => {
    const { location, replaceState, state } = run(p + old);
    expect(location.href).toBe(`https://shop.test${p}${trip}`);
    expect(replaceState.mock.calls[0][0]).toBe(state);
  });

  it('does the same for an address reached by Back or Forward', () => {
    const { location, listeners } = run('/bookings?userId=buyer-1');
    location.href = `https://shop.test${page}${old}`;
    listeners.popstate();
    expect(location.href).toBe(`https://shop.test${page}${trip}`);
  });

  it('does the same for the page the visitor came from', () => {
    expect(run('/bookings', `https://shop.test${page}${old}`).document.referrer).toBe(
      `https://shop.test${page}${trip}`,
    );
  });

  it.each(['', 'https://search.test/?name=x', 'https://shop.test/schedules?date=1'])(
    'leaves other addresses alone (from %j)',
    referrer => {
      const { replaceState, document, listeners } = run('/bookings?userId=buyer-1', referrer);
      listeners.popstate();
      expect(replaceState).not.toHaveBeenCalled();
      expect(document.referrer).toBe(referrer);
    },
  );

  it('leaves an address that is already the trip alone', () => {
    expect(run(page + trip).replaceState).not.toHaveBeenCalled();
  });

  it('runs before any other script that is told the address', () => {
    expect(html.indexOf('purchase-success-address')).toBeLessThan(html.indexOf('<script src='));
    expect(html.indexOf('purchase-success-address')).toBeLessThan(html.indexOf('<script async'));
  });
});
