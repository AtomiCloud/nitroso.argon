// @vitest-environment jsdom
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { waitLocale } from 'svelte-i18n';

vi.mock('svelte', async () => {
  const actual = await vi.importActual<typeof import('svelte')>('svelte');
  // @ts-expect-error svelte/internal ships no type declarations
  const client = (await import('svelte/internal')) as unknown as typeof import('svelte');
  return { ...actual, onMount: client.onMount, onDestroy: client.onDestroy };
});
vi.mock('$app/stores', async () => {
  const { readable, writable } = await import('svelte/store');
  return { page: writable({}), navigating: readable(null), updated: readable(false) };
});
vi.mock('$app/navigation', () => ({ invalidateAll: vi.fn(), goto: vi.fn() }));
vi.mock('airwallex-payment-elements', () => ({ default: { loadAirwallex: vi.fn() } }));
vi.mock('../../../../store', async () => {
  const { writable } = await import('svelte/store');
  return {
    api: writable({
      vTransactionDetail: vi.fn(async () => ({
        ok: true,
        data: [
          {
            id: 'ledger',
            transactionType: 'WithdrawRequest',
            amount: 30,
            from: 'Usable Wallet',
            to: 'Withdraw Reserve',
            createdAt: '2026-12-20T02:30:00Z',
            sourceKind: 'Withdrawal',
            sourceId: 'own-withdrawal',
          },
        ],
      })),
      vPaymentLimitsList: vi.fn(async () => ({ ok: true, data: { minDepositAmount: 5, currency: 'SGD' } })),
      vFeeDetail: vi.fn(async () => ({ ok: true, data: { percentage: 0, flatAmount: 0, cap: 0 } })),
      vWithdrawalSourcesDetail: vi.fn(async () => ({ ok: false, status: 404, data: {} })),
    }),
    problem: writable(null),
  };
});

const { page } = await import('$app/stores');
const { default: WalletPanel } = await import('./WalletPanel.svelte');
const { default: WalletHome } = await import('./WalletHome.svelte');
const { default: DepositPage } = await import('../../../../routes/wallets/deposit/+page.svelte');
let component: { $destroy(): void } | undefined;
const wallet = { id: 'own-wallet', usable: 50, withdrawReserve: 0, bookingReserve: 0 };
beforeAll(async () => {
  await waitLocale('en');
});
afterEach(() => {
  component?.$destroy();
  component = undefined;
  document.body.innerHTML = '';
});

describe('own-wallet withdrawal destinations', () => {
  it.each(['panel', 'home', 'deposit'] as const)('%s passes the admin role to its activity rows', async entry => {
    (page as unknown as { set(value: unknown): void }).set({
      data: {
        locale: 'en',
        viewerTimeZone: 'America/Los_Angeles',
        session: { roles: ['admin'] },
        user: { principal: { id: 'own-user' }, wallet },
      },
      url: new URL('https://example.test/wallets/deposit'),
    });
    component =
      entry === 'panel'
        ? new WalletPanel({
            target: document.body,
            props: { wallet, user: { id: 'own-user' }, own: true, admin: true },
          })
        : entry === 'home'
          ? new WalletHome({ target: document.body, props: { wallet, userId: 'own-user', admin: true } })
          : new DepositPage({ target: document.body });
    await vi.waitFor(() =>
      expect(document.querySelector('[data-testid="activity-row"]')?.getAttribute('href')).toBe(
        '/withdrawals/own-withdrawal',
      ),
    );
  });
});
