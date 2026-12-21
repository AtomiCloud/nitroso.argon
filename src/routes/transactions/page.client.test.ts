// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { waitLocale } from 'svelte-i18n';
import { tick } from 'svelte';
vi.mock('$app/stores', async () => {
  const { writable, readable } = await import('svelte/store');
  return { page: writable({}), navigating: readable(null), updated: readable(false) };
});
vi.mock('$app/navigation', () => ({ goto: vi.fn() }));
vi.mock('lottie-web', () => ({ loadAnimation: vi.fn(() => ({ setSpeed: vi.fn(), destroy: vi.fn() })) }));
vi.mock('../../store', async () => {
  const { writable } = await import('svelte/store');
  return { problem: writable(null) };
});
const { page } = await import('$app/stores');
const { default: TransactionPage } = await import('./+page.svelte');
let component: InstanceType<typeof TransactionPage> | undefined;
const setPage = (query: string, roles = ['admin']) =>
  (page as unknown as { set(value: unknown): void }).set({
    data: {
      locale: 'en',
      viewerTimeZone: 'America/Los_Angeles',
      session: { roles },
      user: { principal: { id: 'signed-in-admin' }, wallet: { usable: 123.45 } },
    },
    url: new URL(`https://example.test/transactions?${query}`),
  });
const rows = Array.from({ length: 21 }, (_, i) => ({
  id: `tx-${i + 1}`,
  name: `Top up ${i + 1}`,
  transactionType: 'Deposit',
  amount: 2,
  createdAt: '2026-12-20T02:30:00Z',
  from: 'Bunny Booker',
  to: 'Usable Wallet',
}));
const data = (pageNumber = 1, hasMore = false, result = rows.slice(0, 20)) =>
  ({ result: ['ok', result], pageNumber, hasMore }) as never;
beforeAll(async () => {
  await waitLocale('en');
});
beforeEach(() => {
  setPage('userId=viewed-user');
});
afterEach(() => {
  component?.$destroy();
  component = undefined;
  document.body.innerHTML = '';
});

describe('transaction scope and page controls', () => {
  it('hides the signed-in admin balance when See all opens another user', async () => {
    component = new TransactionPage({ target: document.body, props: { data: data() } });
    await tick();
    expect(document.querySelector('[data-testid="transaction-balance"]')).toBeNull();
    expect(document.body.textContent).not.toContain('123.45');
  });
  it('also hides the admin balance in an unfiltered all-user history', async () => {
    setPage('');
    component = new TransactionPage({ target: document.body, props: { data: data() } });
    await tick();
    expect(document.querySelector('[data-testid="transaction-balance"]')).toBeNull();
  });
  it('shows the balance only for the signed-in wallet owner', async () => {
    setPage('userId=signed-in-admin');
    component = new TransactionPage({ target: document.body, props: { data: data() } });
    await tick();
    expect(document.querySelector('[data-testid="transaction-balance"]')?.textContent).toContain('123.45');
  });
  it('renders scoped Next/Previous links and the 21st row on page two', async () => {
    component = new TransactionPage({ target: document.body, props: { data: data(1, true) } });
    await vi.waitFor(() => expect(document.querySelector('a[rel="next"]')).not.toBeNull());
    expect(document.querySelector('a[rel="next"]')?.getAttribute('href')).toBe(
      '/transactions?userId=viewed-user&page=2',
    );
    expect(document.querySelectorAll('tbody tr')).toHaveLength(20);
    expect(document.body.textContent).not.toContain('Top up 21');
    setPage('userId=viewed-user&page=2');
    component.$set({ data: data(2, false, rows.slice(20)) });
    await vi.waitFor(() => expect(document.body.textContent).toContain('Top up 21'));
    expect(document.querySelectorAll('tbody tr')).toHaveLength(1);
    expect(document.querySelector('a[rel="prev"]')?.getAttribute('href')).toBe('/transactions?userId=viewed-user');
    expect(document.querySelector('a[rel="next"]')).toBeNull();
    expect(document.querySelector('[data-testid="transaction-balance"]')).toBeNull();
  });
  it('resets pagination and keeps the viewed owner when a filter changes', async () => {
    setPage('userId=viewed-user&page=2');
    component = new TransactionPage({ target: document.body, props: { data: data(2) } });
    await tick();
    const input = document.querySelector<HTMLInputElement>('input')!;
    input.value = 'Ticket&more';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    const { goto } = await import('$app/navigation');
    const href = vi.mocked(goto).mock.calls.at(-1)![0];
    const url = new URL(String(href), 'https://example.test');
    expect(url.searchParams.get('userId')).toBe('viewed-user');
    expect(url.searchParams.get('search')).toBe('Ticket&more');
    expect(url.searchParams.has('page')).toBe(false);
  });
});
