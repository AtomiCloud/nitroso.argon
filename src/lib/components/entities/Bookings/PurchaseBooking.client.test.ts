// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { waitLocale } from 'svelte-i18n';

const goto = vi.hoisted(() => vi.fn());
const purchase = vi.hoisted(() => vi.fn());
vi.mock('$app/stores', async () => {
  const { readable } = await import('svelte/store');
  return {
    page: readable({ url: new URL('https://shop.test/bookings/purchase'), data: { locale: 'en' } }),
    navigating: readable(null),
    updated: readable(false),
  };
});
vi.mock('$app/navigation', () => ({ goto, invalidate: vi.fn(() => Promise.resolve()) }));
vi.mock('svelte-sonner', () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn() } }));
vi.mock('../../../../store', async () => {
  const { readable } = await import('svelte/store');
  const quote = { baseCost: 10, subtotal: 10, final: 10, quote: '10.00' };
  return {
    api: readable({
      vCostSummaryDetail: () => Promise.resolve({ ok: true, data: quote }),
      vPassengerCreate: () => Promise.resolve({ ok: true, data: {} }),
      vBookingPurchaseCreate: purchase,
    }),
  };
});

import '$lib/i18n';
import { toast } from 'svelte-sonner';
import { get } from 'svelte/store';
import { resetServiceStatus, serviceStatus } from '$lib/api/service-status';
const { default: PurchaseBooking } = await import('./PurchaseBooking.svelte');

type Comp = { $destroy(): void };
let mounted: Comp | null = null;
const passenger = { fullName: 'Made Up Person', gender: 'F', passportNumber: 'X0000000', passportExpiry: new Date() };
const mount = (props = {}) => {
  mounted = new (PurchaseBooking as unknown as new (o: { target: Element; props: unknown }) => Comp)({
    target: document.body,
    props: {
      ...{ checked: false, passenger, userId: 'buyer-1', date: '13-01-2027', time: '10:00:00', direction: 'WToJ' },
      ...{ taints: { fullName: true }, errors: [], wallet: 100, cost: 10, quote: '10.00' },
      ...props,
    },
  });
};
const confirmButton = () =>
  [...document.querySelectorAll<HTMLButtonElement>('[role=dialog] button')].find(
    b => b.textContent?.trim() === 'Purchase',
  )!;
const open = async () => {
  document.querySelector('button')!.click();
  await vi.waitFor(() => expect(confirmButton()).toBeTruthy());
};
const settle = () => new Promise(r => setTimeout(r, 400));

beforeAll(async () => {
  await waitLocale('en');
});
beforeEach(() => {
  resetServiceStatus();
  vi.mocked(toast.error).mockClear();
  goto.mockReset().mockResolvedValue(undefined);
  purchase.mockReset().mockResolvedValue({ ok: true, data: { id: 'booking-1' } });
});
afterEach(() => {
  mounted?.$destroy();
  document.body.innerHTML = '';
});

describe.each([false, true])('purchase form (save passenger: %s)', checked => {
  it('buys once, however long the confirmation page takes to open', async () => {
    mount({ checked });
    await open();
    confirmButton().click();
    await vi.waitFor(() => expect(goto).toHaveBeenCalledTimes(1));
    await settle();
    expect(confirmButton().disabled).toBe(true);
    confirmButton().click();
    await settle();
    expect(purchase).toHaveBeenCalledTimes(1);
  });

  it('can be tried again after a purchase that was refused', async () => {
    mount({ checked });
    purchase.mockRejectedValueOnce({ error: { type: 'refused', title: 'refused', detail: 'refused', status: 400 } });
    await open();
    confirmButton().click();
    await vi.waitFor(() => expect(purchase).toHaveBeenCalledTimes(1));
    await settle();
    expect(goto).not.toHaveBeenCalled();
    // the refused dialog finishes closing before it is opened again (a dialog still on its way out is a
    // stale copy of the button)
    await vi.waitFor(() => expect(document.querySelector('[role=dialog]')).toBeNull());
    await open();
    expect(confirmButton().disabled).toBe(false);
  });
});

describe('purchase refused because new bookings are paused', () => {
  const T = 'https://api.zinc.test/docs/nitroso/zinc/api/v1/bookings_disabled';
  it('shows the paused sentence and closes the booking screens at once, whatever the status cache says', async () => {
    mount();
    purchase.mockResolvedValueOnce({
      ok: false,
      status: 409,
      data: null,
      error: { type: T, title: 'Conflict', status: 409, detail: 'bookings_disabled' },
    });
    await open();
    confirmButton().click();
    await vi.waitFor(() => expect(toast.error).toHaveBeenCalled());
    expect(toast.error).toHaveBeenCalledWith(
      'New bookings are paused for now. Your existing bookings are not affected.',
    );
    expect(get(serviceStatus).newBookingsEnabled).toBe(false);
    expect(get(serviceStatus).depositsEnabled).toBe(true);
  });

  it('any other refusal keeps the server text and changes no switch', async () => {
    mount();
    purchase.mockResolvedValueOnce({
      ok: false,
      status: 400,
      data: null,
      error: {
        type: 'https://api.zinc.test/docs/nitroso/zinc/api/v1/other',
        title: 'Bad',
        status: 400,
        detail: 'Something else',
      },
    });
    await open();
    confirmButton().click();
    await vi.waitFor(() => expect(toast.error).toHaveBeenCalledWith('Something else'));
    expect(get(serviceStatus)).toEqual({ depositsEnabled: true, newBookingsEnabled: true });
  });
});
