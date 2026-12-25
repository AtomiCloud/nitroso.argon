// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { waitLocale } from 'svelte-i18n';
import { tick } from 'svelte';
vi.mock('@auth/sveltekit/client', () => ({ signIn: vi.fn(), signOut: vi.fn() }));
vi.mock('$app/stores', async () => {
  const { writable, readable } = await import('svelte/store');
  return { page: writable({}), navigating: readable(null), updated: readable(false) };
});
const { page } = await import('$app/stores');
const { default: Account } = await import('./account.svelte');

// mock people only
const USER = {
  principal: { id: 'user-mock-1', username: 'mock.person' },
  wallet: { id: 'wallet-mock-1', usable: 12.5 },
};
let component: InstanceType<typeof Account> | undefined;

async function openMenu(roles: string[]) {
  (page as unknown as { set(v: unknown): void }).set({
    data: { session: { roles, user: { email: 'mock@example.test' } }, user: USER },
  });
  component = new Account({ target: document.body });
  await tick();
  const trigger = document.querySelector<HTMLElement>('button[data-menu-trigger]')!;
  trigger.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
  await vi.waitFor(() => expect(document.querySelector('[role="menu"]')).not.toBeNull());
  const menu = document.querySelector('[role="menu"]')!;
  const links = [...menu.querySelectorAll<HTMLAnchorElement>('a[data-testid^="account-link-"]')].map(a => [
    a.getAttribute('data-testid')!.replace('account-link-', ''),
    a.getAttribute('href'),
  ]);
  const headings = [...menu.querySelectorAll('[data-testid^="account-heading-"]')].map(h => h.textContent!.trim());
  return { menu, links, headings };
}

beforeAll(async () => {
  await waitLocale('en');
});
beforeEach(() => {
  document.body.innerHTML = '';
});
afterEach(() => {
  component?.$destroy();
  component = undefined;
  document.body.innerHTML = '';
});

describe('account menu by role', () => {
  it('customer: today’s flat list, same hrefs, no headings', async () => {
    const { menu, links, headings } = await openMenu(['user']);
    expect(headings).toEqual([]);
    expect(links).toEqual([
      ['balance', '/wallets/wallet-mock-1'],
      ['bookings', '/bookings?userId=user-mock-1'],
      ['passengers', '/passengers?userId=user-mock-1'],
      ['withdrawals', '/withdrawals?userId=user-mock-1'],
      ['transactions', '/transactions?userId=user-mock-1'],
      ['profile', '/profile'],
    ]);
    expect(menu.querySelector('[data-testid="account-logout"]')).not.toBeNull();
  });

  it('customer: keeps the thin line between the balance and the rest, as today', async () => {
    const { menu } = await openMenu(['user']);
    // one under the name block, one between Balance and Manage Bookings
    expect(menu.querySelectorAll('[role="separator"]').length).toBe(2);
    const order = [...menu.querySelectorAll('[role="separator"], [data-testid^="account-link-"]')].map(
      e => e.getAttribute('data-testid') ?? 'sep',
    );
    expect(order.slice(0, 4)).toEqual(['sep', 'account-link-balance', 'sep', 'account-link-bookings']);
  });

  it('owner role WITHOUT admin gets the customer menu: no headings, no owner or staff links', async () => {
    const { links, headings } = await openMenu(['user', 'owner']);
    expect(headings).toEqual([]);
    expect(links.map(l => l[0])).toEqual([
      'balance',
      'bookings',
      'passengers',
      'withdrawals',
      'transactions',
      'profile',
    ]);
    expect(links[1][1]).toBe('/bookings?userId=user-mock-1');
  });

  it('admin: five headings (no Partners and access), exact links in order, no owner links', async () => {
    const { links, headings } = await openMenu(['user', 'admin']);
    expect(headings).toEqual(['Operations', 'Money', 'Prices', 'Reports', 'My account']);
    expect(links).toEqual([
      ['bookings', '/bookings'],
      ['passengers', '/passengers'],
      ['users', '/users'],
      ['serviceSwitches', '/service-switches'],
      ['searchPayments', '/payments/search'],
      ['wallets', '/wallets'],
      ['withdrawals', '/withdrawals'],
      ['transactions', '/transactions'],
      ['repairPayments', '/payments/repair'],
      ['fundingLosses', '/funding-losses'],
      ['costs', '/costs'],
      ['discounts', '/discounts'],
      ['fees', '/fees'],
      ['stats', '/stats'],
      ['analysis', '/analysis'],
      ['balance', '/wallets/wallet-mock-1'],
      ['profile', '/profile'],
    ]);
  });

  it('owner: every group, owner-only links in their groups', async () => {
    const { links, headings } = await openMenu(['user', 'admin', 'owner']);
    expect(headings).toEqual(['Operations', 'Money', 'Prices', 'Reports', 'Partners and access', 'My account']);
    expect(links.map(l => l[0])).toEqual([
      'bookings',
      'passengers',
      'users',
      'serviceSwitches',
      'searchPayments',
      'wallets',
      'withdrawals',
      'transactions',
      'repairPayments',
      'fundingLosses',
      'cashFloat',
      'costs',
      'discounts',
      'fees',
      'stats',
      'analysis',
      'pnl',
      'audit',
      'partners',
      'invoices',
      'roles',
      'balance',
      'profile',
    ]);
    expect(Object.fromEntries(links)).toMatchObject({
      serviceSwitches: '/service-switches',
      cashFloat: '/cash-float',
      pnl: '/pnl',
      audit: '/audit',
      partners: '/partners',
      invoices: '/partners/invoices',
      roles: '/roles',
    });
  });

  it('the menu scrolls inside the screen and rows are 44 px on a phone and tighter (32 px) from md up', async () => {
    const { menu } = await openMenu(['user', 'admin', 'owner']);
    expect(menu.className).toContain('overflow-y-auto');
    expect(menu.className).toContain('max-h-[calc(100dvh-4rem)]');
    const items = menu.querySelectorAll('a[data-testid^="account-link-"] [role="menuitem"]');
    expect(items.length).toBeGreaterThan(0);
    for (const item of items) {
      expect(item.className).toContain('min-h-11');
      expect(item.className).toContain('md:min-h-8');
    }
  });
});
