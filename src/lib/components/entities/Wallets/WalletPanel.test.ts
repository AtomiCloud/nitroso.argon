import { beforeAll, describe, expect, it, vi } from 'vitest';

vi.mock('$app/stores', async () => {
  const { readable } = await import('svelte/store');
  return { page: readable({ data: { locale: 'en' } }), navigating: readable(null), updated: readable(false) };
});
vi.mock('$app/navigation', () => ({ invalidateAll: vi.fn(), goto: vi.fn() }));

import { waitLocale } from 'svelte-i18n';
import WalletPanel from './WalletPanel.svelte';
import WalletHeader from './WalletHeader.svelte';
import { CARD, CHOICE_AMOUNT, LINE_AMOUNT, ROW_AMOUNT } from './money-type';

type Renderable = { render(props: Record<string, unknown>): { html: string } };
const render = (props: Record<string, unknown>) => (WalletPanel as unknown as Renderable).render(props).html;
const wallet = { id: 'w-1', usable: 170, withdrawReserve: 12.5, bookingReserve: 0 };
const user = { id: 'u-1', username: 'kirin_tan' };

beforeAll(async () => {
  await waitLocale('en');
});

describe('wallet panel (the wallet block of /wallets/[id] and /users/[id])', () => {
  it('takes the full width of the content column: no half-width cap on desktop', () => {
    const html = render({ wallet, user, admin: true });
    const panel = html.match(/<div class="([^"]*)" data-testid="wallet-panel"/);
    expect(panel?.[1]).toContain('w-full');
    expect(panel?.[1]).not.toMatch(/max-w-/);
  });

  it("someone else's wallet: read-only header (no Top up / Withdraw) and the Admin tools open", () => {
    const html = render({ wallet, user, admin: true });
    expect(html).toContain('data-testid="wallet-header"');
    expect(html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ')).toContain('Balance S$ 170.00');
    expect(html).toContain('S$12.50 being withdrawn');
    expect(html).toContain('/withdrawals?userId=u-1&amp;inProgress=true');
    expect(html).not.toContain('data-testid="wallet-topup"');
    expect(html.match(/data-testid="recent-activity"/g)).toHaveLength(1);
    expect(html).toContain('/transactions?userId=u-1');
    expect(html).toMatch(
      /<details[^>]*open[^>]*data-testid="admin-wallet-tools"|<details[^>]*data-testid="admin-wallet-tools"[^>]*open/,
    );
  });

  it('own wallet: the wallet home with Top up / Withdraw, and the Admin tools collapsed', () => {
    const html = render({ wallet, user, own: true, admin: true });
    expect(html).toContain('data-testid="wallet-topup"');
    expect(html).toContain('data-testid="wallet-withdraw"');
    expect(html.match(/data-testid="recent-activity"/g)).toHaveLength(1);
    expect(html).toContain('/transactions?userId=u-1');
    const tools = html.match(/<details[^>]*data-testid="admin-wallet-tools"[^>]*>/)?.[0] ?? '';
    expect(tools).not.toBe('');
    expect(tools).not.toMatch(/\sopen/);
  });

  it('shows no Admin tools to non-admins', () => {
    const html = render({ wallet, user, admin: false });
    expect(html).toContain('data-testid="wallet-header"');
    expect(html).not.toContain('data-testid="admin-wallet-tools"');
  });

  it('the header puts balance and buttons in one row only from lg; stacked on a phone', () => {
    const html = (WalletHeader as unknown as Renderable).render({ wallet }).html;
    expect(html).toContain('lg:flex lg:items-end lg:justify-between');
    expect(html).toMatch(/class="mt-4 grid grid-cols-2[^"]*lg:mt-0/);
  });
});

describe('money type scale', () => {
  it('amounts are bold and step down hero > row > line; cards use the wallet header radius', () => {
    for (const c of [CHOICE_AMOUNT, ROW_AMOUNT, LINE_AMOUNT]) expect(c).toContain('font-bold');
    expect(CHOICE_AMOUNT).toContain('text-3xl');
    expect(ROW_AMOUNT).toContain('text-2xl');
    expect(LINE_AMOUNT).toContain('text-lg');
    expect(CARD).toBe('rounded-3xl');
  });
});
