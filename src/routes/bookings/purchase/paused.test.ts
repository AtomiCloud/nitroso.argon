import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const pageData = vi.hoisted(() => ({
  value: {} as Record<string, unknown>,
  query: '',
}));
vi.mock('$app/stores', async () => {
  const { readable } = await import('svelte/store');
  return {
    page: {
      subscribe: (run: (v: unknown) => void) =>
        readable({
          data: pageData.value,
          url: new URL(
            `https://shop.test/bookings/purchase?date=13-01-2099&time=10:00:00&direction=WToJ${pageData.query}`,
          ),
        }).subscribe(run),
    },
    navigating: readable(null),
    updated: readable(false),
  };
});
vi.mock('$app/navigation', () => ({
  invalidateAll: vi.fn(),
  goto: vi.fn(),
  invalidate: vi.fn(),
  preloadCode: vi.fn(),
}));
vi.mock('../../../store', async () => {
  const { writable } = await import('svelte/store');
  return { api: writable({}), problem: writable(null) };
});

import { waitLocale } from 'svelte-i18n';
import { resetServiceStatus, serviceStatus } from '$lib/api/service-status';
import PurchasePage from './+page.svelte';

type Renderable = { render(props: Record<string, unknown>): { html: string } };
const html = () =>
  (PurchasePage as unknown as Renderable).render({
    data: {
      result: ['ok', [[], { baseCost: 10, subtotal: 10, final: 10, quote: '10.00' }]],
      eligibility: { eligible: false, fee: 0 },
      booked: [],
    },
  }).html;

const session = (roles: string[]) => ({ roles, user: { email: 'mock@example.test' } });
const asViewer = (roles: string[], id: string, query: string) => {
  pageData.value = {
    locale: 'en',
    session: session(roles),
    user: { principal: { id }, wallet: { id: 'w-1', usable: 50 } },
  };
  pageData.query = query;
};

beforeAll(async () => {
  await waitLocale('en');
});
beforeEach(() => {
  resetServiceStatus();
});
afterEach(() => resetServiceStatus());

describe('/bookings/purchase while new bookings are paused', () => {
  beforeEach(() => serviceStatus.set({ depositsEnabled: true, newBookingsEnabled: false }));

  it('a customer sees the notice, not the form', () => {
    asViewer(['user'], 'cust-1', '&userId=cust-1');
    const out = html();
    expect(out).toContain('data-testid="service-closed-bookings"');
    expect(out).not.toContain('data-testid="purchase-form"');
  });

  it('staff buying for themselves, or with no target, see the notice', () => {
    asViewer(['user', 'admin'], 'staff-1', '&userId=staff-1');
    expect(html()).toContain('data-testid="service-closed-bookings"');
    asViewer(['user', 'admin'], 'staff-1', '');
    expect(html()).toContain('data-testid="service-closed-bookings"');
  });

  it('staff buying for ANOTHER user keep the form (zinc keeps it open so staff can help)', () => {
    asViewer(['user', 'admin'], 'staff-1', '&userId=cust-1');
    const out = html();
    expect(out).not.toContain('data-testid="service-closed-bookings"');
    expect(out).toContain('data-testid="purchase-form"');
  });

  it('a customer who types someone else\u2019s id in the address still sees the notice', () => {
    asViewer(['user'], 'cust-1', '&userId=cust-2');
    expect(html()).toContain('data-testid="service-closed-bookings"');
  });
});

describe('/bookings/purchase while open', () => {
  it('shows the form to a customer', () => {
    asViewer(['user'], 'cust-1', '&userId=cust-1');
    expect(html()).toContain('data-testid="purchase-form"');
  });
});
