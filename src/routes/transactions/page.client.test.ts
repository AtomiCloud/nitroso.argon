// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { waitLocale } from 'svelte-i18n';
import { tick } from 'svelte';
import { walletLifecycles } from '../../../tests/fixtures/wallet-movements';
vi.mock('$app/stores', async () => {
  const { writable, readable } = await import('svelte/store');
  return { page: writable({}), navigating: readable(null), updated: readable(false) };
});
vi.mock('$app/navigation', () => ({ goto: vi.fn(), invalidate: vi.fn() }));
vi.mock('lottie-web', () => ({ loadAnimation: vi.fn(() => ({ setSpeed: vi.fn(), destroy: vi.fn() })) }));
vi.mock('../../store', async () => {
  const { writable } = await import('svelte/store');
  return { problem: writable(null) };
});
const { page } = await import('$app/stores');
const { typedFilter } = await import('$lib/typed-filters');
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
    expect(document.querySelectorAll('[data-testid="transaction-row"]')).toHaveLength(20);
    expect(document.querySelector('[data-transaction-id="tx-21"]')).toBeNull();
    setPage('userId=viewed-user&page=2');
    component.$set({ data: data(2, false, rows.slice(20)) });
    await vi.waitFor(() => expect(document.querySelector('[data-transaction-id="tx-21"]')).not.toBeNull());
    expect(document.querySelectorAll('[data-testid="transaction-row"]')).toHaveLength(1);
    expect(document.querySelector('a[rel="prev"]')?.getAttribute('href')).toBe('/transactions?userId=viewed-user');
    expect(document.querySelector('a[rel="next"]')).toBeNull();
    expect(document.querySelector('[data-testid="transaction-balance"]')).toBeNull();
  });
  it('shows methods, movement icons, signed money, viewer dates and source links', async () => {
    const rich = [
      {
        ...rows[0],
        sourceKind: 'Payment',
        sourceId: 'p',
        paymentMethod: 'googlepay',
        cardBrand: 'visa',
        cardLast4: '2246',
      },
      {
        ...rows[1],
        transactionType: 'WithdrawRequest',
        sourceKind: 'Withdrawal',
        sourceId: 'w',
        from: 'Usable Wallet',
        to: 'Withdraw Reserve',
      },
      { ...rows[2], transactionType: 'BookingRefund', sourceKind: 'Booking', sourceId: 'b' },
    ];
    component = new TransactionPage({ target: document.body, props: { data: data(1, false, rich) } });
    await vi.waitFor(() => expect(document.querySelectorAll('[data-testid="transaction-row"]')).toHaveLength(3));
    const links = document.querySelectorAll<HTMLAnchorElement>('[data-testid="transaction-row"]');
    expect(links[0].textContent).toContain('Top up · Google Pay (Visa)');
    expect(links[0].textContent).not.toContain('2246');
    expect(links[0].querySelector('[data-activity-icon="wallet"] svg')).not.toBeNull();
    expect(links[0].querySelector('[data-testid="activity-amount"]')?.className).toContain('text-2xl');
    expect(links[0].querySelector('[data-testid="activity-amount"]')?.textContent).toBe('+S$2.00');
    expect(links[0].querySelector('time')?.textContent).toContain('PST');
    expect(links[0].querySelector('time')?.textContent).toContain('19');
    expect(links[1].getAttribute('href')).toBe('/withdrawals/w');
    expect(links[1].querySelector('[data-testid="activity-amount"]')?.textContent).toBe('-S$2.00');
    expect(links[1].querySelector('[data-testid="activity-amount"]')?.className).not.toContain('emerald');
    expect(links[2].getAttribute('href')).toBe('/bookings/b');
  });
  it.each(walletLifecycles)(
    '$name avoids duplicate balance debits in the full list',
    async ({ rows, amounts, effects }) => {
      component = new TransactionPage({ target: document.body, props: { data: data(1, false, rows as never) } });
      await vi.waitFor(() =>
        expect(document.querySelectorAll('[data-testid="transaction-row"]')).toHaveLength(rows.length),
      );
      const rendered = [...document.querySelectorAll('[data-testid="activity-amount"]')];
      expect(rendered.map(element => element.textContent)).toEqual(amounts);
      effects.forEach((effect, i) => {
        expect(rendered[i].className.includes('emerald')).toBe(effect === 'in');
        expect(rendered[i].className.includes('text-muted-foreground')).toBe(effect === 'info');
      });
    },
  );
  it('keeps the raw searchable name visible below the movement label, with a tap cue', async () => {
    setPage('');
    component = new TransactionPage({
      target: document.body,
      props: { data: data(1, false, [{ ...rows[0], name: 'Deposit via Airwallex' }]) },
    });
    await vi.waitFor(() =>
      expect(document.querySelector('[data-testid="activity-raw-name"]')?.textContent).toBe('Deposit via Airwallex'),
    );
    expect(document.querySelector('[data-testid="activity-tap-cue"]')).not.toBeNull();
  });
  it('takes a customer withdrawal directly to its status timeline', async () => {
    setPage('userId=signed-in-admin', []);
    component = new TransactionPage({
      target: document.body,
      props: {
        data: data(1, false, [
          { ...rows[0], transactionType: 'WithdrawRequest', sourceKind: 'Withdrawal', sourceId: 'w' },
        ] as never),
      },
    });
    await vi.waitFor(() => expect(document.querySelector('[data-testid="transaction-row"]')).not.toBeNull());
    expect(document.querySelector('[data-testid="transaction-row"]')?.getAttribute('href')).toBe(
      '/withdrawals/w?view=customer',
    );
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
    expect(String(href)).not.toMatch(/Ticket|more/);
    expect(typedFilter('transaction')).toBe('Ticket&more');
    expect(url.searchParams.has('page')).toBe(false);
  });
});
