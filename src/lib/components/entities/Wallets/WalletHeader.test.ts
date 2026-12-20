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
  it('shows the big balance with Usable and Held that add up to it', () => {
    const t = text(
      render({
        wallet: { usable: 170, withdrawReserve: 12.5, bookingReserve: 0 },
        withdrawHref: '/withdrawals?userId=u',
      }),
    );
    expect(t).toContain('Wallet balance');
    expect(t).toContain('S$ 182.50');
    expect(t).toContain('Usable S$170.00');
    expect(t).toContain('Held (Money held for a withdrawal) S$12.50');
    expect(t).not.toContain('In bookings');
  });

  it('shows money held for bookings only when there is some', () => {
    const t = text(render({ wallet: { usable: 10, withdrawReserve: 0, bookingReserve: 4.6 } }));
    expect(t).toContain('S$ 14.60');
    expect(t).toContain('In bookings S$4.60');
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
    const html = render({ wallet: { usable: 5, withdrawReserve: 0, bookingReserve: 0 }, showActions: false });
    expect(text(html)).toContain('S$ 5.00');
    expect(html).not.toContain('data-testid="wallet-topup"');
    expect(html).not.toContain('data-testid="wallet-withdraw"');
  });
});
