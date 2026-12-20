import { beforeAll, describe, expect, it, vi } from 'vitest';

vi.mock('$app/stores', async () => {
  const { readable } = await import('svelte/store');
  return { page: readable({ data: { locale: 'en' } }), navigating: readable(null), updated: readable(false) };
});

import { waitLocale } from 'svelte-i18n';
import WalletHeader from './WalletHeader.svelte';

type Renderable = { render(props: Record<string, unknown>): { html: string } };
const render = (props: Record<string, unknown>) => (WalletHeader as unknown as Renderable).render(props).html;
const text = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');

beforeAll(async () => {
  await waitLocale('en');
});

describe('wallet header', () => {
  it('shows usable alone as balance and links one outgoing withdrawal to its status', () => {
    const html = render({
      wallet: { usable: 0, withdrawReserve: 25, bookingReserve: 0 },
      userId: 'u',
      openWithdrawals: [{ id: 'withdrawal-1' }],
    });
    const t = text(html);
    expect(t).toContain('Balance S$ 0.00');
    expect(t).toContain('S$25.00 on its way to you');
    expect(t).not.toContain('Held');
    expect(html).toContain('href="/withdrawals/withdrawal-1"');
    expect(html).not.toContain('data-testid="wallet-in-bookings"');
  });

  it('links several open withdrawals to the user’s in-progress list', () => {
    const html = render({
      wallet: { usable: 2, withdrawReserve: 15, bookingReserve: 2 },
      userId: 'u',
      openWithdrawals: [{ id: 'one' }, { id: 'two' }],
    });
    expect(text(html)).toContain('Balance S$ 2.00');
    expect(text(html)).toContain('S$15.00 on its way to you');
    expect(text(html)).toContain('S$2.00 in bookings');
    expect(html).toContain('href="/withdrawals?userId=u&amp;inProgress=true"');
    expect(html).toContain('href="/bookings?userId=u&amp;status=Pending"');
  });

  it('hides both reserve links when zero and keeps the filtered fallback before lookup', () => {
    const empty = render({ wallet: { usable: 0, withdrawReserve: 0, bookingReserve: 0 }, userId: 'u' });
    expect(text(empty)).toContain('Balance S$ 0.00');
    expect(empty).not.toContain('data-testid="wallet-outgoing"');
    expect(empty).not.toContain('data-testid="wallet-in-bookings"');
    const loading = render({ wallet: { usable: 0, withdrawReserve: 25, bookingReserve: 0 }, userId: 'u' });
    expect(loading).toContain('href="/withdrawals?userId=u&amp;inProgress=true"');
  });

  it('has Top up and Withdraw, each at least 44px tall', () => {
    const html = render({
      wallet: { usable: 1, withdrawReserve: 0, bookingReserve: 0 },
      withdrawHref: '/withdrawals?userId=u',
    });
    expect(html).toMatch(/data-testid="wallet-topup"[^>]*>|<button[^>]*data-testid="wallet-topup"/);
    expect(html).toContain('href="/withdrawals?userId=u"');
    for (const id of ['wallet-topup', 'wallet-withdraw']) {
      const tag = html.match(new RegExp(`<(?:a|button)[^>]*data-testid="${id}"[^>]*>`))?.[0] ?? '';
      expect(tag).toContain('min-h-12');
    }
  });
});

describe('wallet header, read-only (staff viewing someone else)', () => {
  it('shows the balance but no Top up / Withdraw', () => {
    const html = render({
      wallet: { usable: 5, withdrawReserve: 25, bookingReserve: 2 },
      userId: 'other',
      showActions: false,
    });
    expect(text(html)).toContain('Balance S$ 5.00');
    expect(text(html)).toContain('S$25.00 on its way to you');
    expect(text(html)).toContain('S$2.00 in bookings');
    expect(html).toContain('/withdrawals?userId=other&amp;inProgress=true');
    expect(html).toContain('/bookings?userId=other&amp;status=Pending');
    expect(html).not.toContain('data-testid="wallet-topup"');
    expect(html).not.toContain('data-testid="wallet-withdraw"');
  });
});
