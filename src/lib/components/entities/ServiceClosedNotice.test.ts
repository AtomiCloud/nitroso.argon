import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const pageData = vi.hoisted(() => ({
  value: {
    locale: 'en',
    user: { wallet: { id: 'w-1', usable: 12, withdrawReserve: 0, bookingReserve: 0 }, principal: { id: 'u-1' } },
  } as Record<string, unknown>,
}));
vi.mock('$app/stores', async () => {
  const { readable } = await import('svelte/store');
  return {
    page: {
      subscribe: (run: (v: unknown) => void) => readable({ data: pageData.value }).subscribe(run),
    },
    navigating: readable(null),
    updated: readable(false),
  };
});
vi.mock('$app/navigation', () => ({ invalidateAll: vi.fn(), goto: vi.fn() }));
vi.mock('../../../store', async () => {
  const { writable } = await import('svelte/store');
  return { api: writable({}), problem: writable(null) };
});

import { waitLocale } from 'svelte-i18n';
import en from '$lib/i18n/locales/en.json';
import ms from '$lib/i18n/locales/ms.json';
import zh from '$lib/i18n/locales/zh.json';
import { resetServiceStatus, serviceStatus } from '$lib/api/service-status';
import { describeProblem } from './Withdrawals/pieces/problem';
import ServiceClosedNotice from './ServiceClosedNotice.svelte';
import WalletHeader from './Wallets/WalletHeader.svelte';
import WalletHome from './Wallets/WalletHome.svelte';
import DepositPage from '../../../routes/wallets/deposit/+page.svelte';

type Renderable = { render(props: Record<string, unknown>): { html: string } };
const render = (c: unknown, props: Record<string, unknown> = {}) => (c as Renderable).render(props).html;
const text = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
const wallet = { id: 'w-1', usable: 12, withdrawReserve: 0, bookingReserve: 0 };

beforeAll(async () => {
  await waitLocale('en');
});
beforeEach(() => resetServiceStatus());
afterEach(() => resetServiceStatus());

describe('service-paused notices', () => {
  it('say what is closed and what still works, in plain words', () => {
    const deposits = text(render(ServiceClosedNotice, { kind: 'deposits' }));
    expect(deposits).toContain('Top-ups are paused for now.');
    expect(deposits).toContain('Your balance and bookings are not affected.');
    const bookings = text(render(ServiceClosedNotice, { kind: 'bookings', href: '/bookings?userId=u-1' }));
    expect(bookings).toContain('New bookings are paused for now.');
    expect(bookings).toContain('Your existing bookings are not affected.');
    expect(render(ServiceClosedNotice, { kind: 'bookings', href: '/bookings?userId=u-1' })).toContain(
      'href="/bookings?userId=u-1"',
    );
  });

  it('every locale argon ships (en, ms, zh) has the notice and both refusal messages', () => {
    for (const cat of [en, ms, zh]) {
      for (const k of [
        'depositsTitle',
        'depositsBody',
        'bookingsTitle',
        'bookingsBody',
        'viewWallet',
        'viewBookings',
      ] as const)
        expect(cat.serviceClosed[k].length, k).toBeGreaterThan(3);
      expect(cat.withdrawals.pieces.problem.deposits_disabled.length).toBeGreaterThan(3);
      expect(cat.withdrawals.pieces.problem.bookings_disabled.length).toBeGreaterThan(3);
    }
    expect(zh.serviceClosed.depositsTitle).not.toBe(en.serviceClosed.depositsTitle);
    expect(ms.serviceClosed.depositsTitle).not.toBe(en.serviceClosed.depositsTitle);
  });

  it('the Chinese sentences say "for now" (目前) in the notice and in the refusal text', () => {
    const p = zh.withdrawals.pieces.problem as Record<string, string>;
    for (const text of [
      zh.serviceClosed.depositsTitle,
      zh.serviceClosed.bookingsTitle,
      p.deposits_disabled,
      p.bookings_disabled,
    ])
      expect(text).toContain('目前');
  });

  it('a 409 deposits_disabled / bookings_disabled from zinc reads as the closed notice, not a generic failure', () => {
    const t = (k: string) => k.split('.').reduce<unknown>((o, p) => (o as Record<string, unknown>)[p], en) as string;
    const T = (c: string) => `https://api.zinc.test/docs/nitroso/zinc/api/v1/${c}`;
    expect(describeProblem({ type: T('deposits_disabled'), status: 409 }, t, 'fallback')).toBe(
      'Top-ups are paused for now. Your balance and bookings are not affected.',
    );
    expect(describeProblem({ type: T('bookings_disabled'), status: 409 }, t, 'fallback')).toContain(
      'New bookings are paused for now. Your existing bookings are not affected.',
    );
  });
});

describe('Top up entry points', () => {
  it('wallet header: Top up is there while deposits are open and no closed note is shown', () => {
    const html = render(WalletHeader, { wallet, withdrawHref: '/withdrawals?userId=u' });
    expect(html).toContain('data-testid="wallet-topup"');
    expect(html).not.toContain('wallet-topups-closed');
  });

  it('wallet header: with deposits closed Top up is gone, Withdraw stays and a short note says so', () => {
    serviceStatus.set({ depositsEnabled: false, newBookingsEnabled: true });
    const html = render(WalletHeader, { wallet, withdrawHref: '/withdrawals?userId=u' });
    expect(html).not.toContain('data-testid="wallet-topup"');
    expect(html).toContain('data-testid="wallet-withdraw"');
    expect(html).toContain('data-testid="wallet-topups-closed"');
    expect(text(html)).toContain('Top-ups are paused for now.');
    expect(text(html)).toContain('Your balance and bookings are not affected.');
  });

  it('a read-only staff header (someone else’s wallet) gets no closed note', () => {
    serviceStatus.set({ depositsEnabled: false, newBookingsEnabled: true });
    expect(render(WalletHeader, { wallet, showActions: false })).not.toContain('wallet-topups-closed');
  });

  it('wallet home: no Top up sheet is mounted while deposits are closed', () => {
    const open = render(WalletHome, { wallet, userId: 'u-1', topUpOpen: true });
    expect(open).toContain('data-testid="topup-sheet"');
    serviceStatus.set({ depositsEnabled: false, newBookingsEnabled: true });
    const closed = render(WalletHome, { wallet, userId: 'u-1', topUpOpen: true });
    expect(closed).not.toContain('data-testid="topup-sheet"');
    expect(closed).not.toContain('data-testid="wallet-topup"');
  });

  it('/wallets/deposit shows the notice instead of the form, and keeps the balance and Withdraw', () => {
    expect(render(DepositPage)).toContain('data-testid="topup-sheet"');
    expect(render(DepositPage)).not.toContain('service-closed-deposits');
    serviceStatus.set({ depositsEnabled: false, newBookingsEnabled: true });
    const html = render(DepositPage);
    expect(html).toContain('data-testid="service-closed-deposits"');
    expect(html).not.toContain('data-testid="topup-sheet"');
    expect(html).not.toContain('data-testid="topup-submit"');
    expect(html).toContain('data-testid="wallet-withdraw"');
    // one notice, not two
    expect(html.match(/Top-ups are paused for now\./g)).toHaveLength(1);
  });
});
