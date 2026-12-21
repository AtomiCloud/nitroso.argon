// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { waitLocale } from 'svelte-i18n';
import { tick } from 'svelte';
import { walletLifecycles } from '../../../../../tests/fixtures/wallet-movements';
const request = vi.hoisted(() => vi.fn());
vi.mock('svelte', async () => {
  const actual = await vi.importActual<typeof import('svelte')>('svelte');
  // @ts-expect-error svelte/internal ships no type declarations
  const client = (await import('svelte/internal')) as unknown as typeof import('svelte');
  return { ...actual, onMount: client.onMount, onDestroy: client.onDestroy };
});
vi.mock('$app/stores', async () => {
  const { writable, readable } = await import('svelte/store');
  return {
    page: writable({ data: { locale: 'en', viewerTimeZone: 'America/Los_Angeles' } }),
    navigating: readable(null),
    updated: readable(false),
  };
});
vi.mock('../../../../store', async () => {
  const { readable } = await import('svelte/store');
  return { api: readable({ vTransactionDetail: request }) };
});
const { default: RecentActivity } = await import('./RecentActivity.svelte');
let component: InstanceType<typeof RecentActivity> | undefined;
beforeAll(async () => {
  await waitLocale('en');
});
beforeEach(() => {
  request.mockReset();
});
afterEach(() => {
  component?.$destroy();
  component = undefined;
  document.body.innerHTML = '';
});
const mount = (userId = 'own-user', walletId = 'own-wallet') =>
  (component = new RecentActivity({ target: document.body, props: { userId, walletId } }));
const movement = {
  id: 'tx',
  transactionType: 'Deposit',
  amount: 5,
  createdAt: '2026-12-20T02:30:00Z',
  from: 'Bunny Booker',
  to: 'Usable Wallet',
};

describe('recent activity card', () => {
  it.each(walletLifecycles)(
    '$name avoids duplicate balance debits in Recent activity',
    async ({ rows, amounts, effects }) => {
      request.mockResolvedValue({ ok: true, data: rows });
      mount();
      await vi.waitFor(() =>
        expect(document.querySelectorAll('[data-testid="activity-row"]')).toHaveLength(rows.length),
      );
      const rendered = [...document.querySelectorAll('[data-testid="activity-amount"]')];
      expect(rendered.map(element => element.textContent)).toEqual(amounts);
      effects.forEach((effect, i) => {
        expect(rendered[i].className.includes('emerald')).toBe(effect === 'in');
        expect(rendered[i].className.includes('text-muted-foreground')).toBe(effect === 'info');
      });
    },
  );
  it.each([
    ['en', 'Top up · Visa ending 5624'],
    ['zh', '充值 · Visa 尾号 5624'],
    ['ms', 'Tambah nilai · Visa berakhir dengan 5624'],
  ])('renders payment facts and their icon in %s', async (locale, label) => {
    await waitLocale(locale);
    const { page } = await import('$app/stores');
    (page as unknown as { set(value: unknown): void }).set({ data: { locale, viewerTimeZone: 'America/Los_Angeles' } });
    request.mockResolvedValue({
      ok: true,
      data: [
        {
          ...movement,
          sourceKind: 'Payment',
          sourceId: 'p',
          paymentMethod: 'card',
          cardBrand: 'visa',
          cardLast4: '5624',
        },
      ],
    });
    mount();
    await vi.waitFor(() => expect(document.querySelector('[data-testid="activity-label"]')?.textContent).toBe(label));
    expect(document.querySelector('[data-activity-icon="card"] svg')).not.toBeNull();
  });
  it.each([false, true])(
    'links withdrawals to their status page (admin=%s), without inventing a status',
    async admin => {
      await waitLocale('en');
      const { page } = await import('$app/stores');
      (page as unknown as { set(value: unknown): void }).set({
        data: { locale: 'en', viewerTimeZone: 'America/Los_Angeles' },
      });
      request.mockResolvedValue({
        ok: true,
        data: [
          {
            ...movement,
            transactionType: 'WithdrawRequest',
            sourceKind: 'Withdrawal',
            sourceId: 'withdrawal',
            from: 'Usable Wallet',
            to: 'Withdraw Reserve',
          },
        ],
      });
      component = new RecentActivity({
        target: document.body,
        props: { userId: 'own-user', walletId: 'own-wallet', admin },
      });
      await vi.waitFor(() => expect(document.querySelector('[data-testid="activity-row"]')).not.toBeNull());
      const row = document.querySelector('[data-testid="activity-row"]')!;
      expect(row.getAttribute('href')).toBe(`/withdrawals/withdrawal${admin ? '' : '?view=customer'}`);
      expect(row.querySelector('[data-activity-icon="withdrawal"] svg')).not.toBeNull();
      expect(row.textContent).toContain('-S$5.00');
      expect(row.textContent).not.toContain('Pending');
    },
  );
  it('reserves eight skeleton rows until the request completes', async () => {
    request.mockReturnValue(new Promise(() => {}));
    mount();
    await tick();
    expect(document.querySelectorAll('[data-testid="activity-loading"] > div')).toHaveLength(8);
    expect(document.querySelector('[aria-busy="true"]')).not.toBeNull();
    expect(document.querySelector('[data-testid="activity-see-all"]')?.getAttribute('href')).toBe(
      '/transactions?userId=own-user',
    );
    expect(document.querySelector('[data-testid="activity-see-all"]')?.textContent).toContain('See all transactions');
  });
  it('renders viewer-zone event time, signed green money, and a transaction link', async () => {
    request.mockResolvedValue({ ok: true, data: [movement] });
    mount();
    await vi.waitFor(() => expect(document.querySelector('[data-testid="activity-row"]')).not.toBeNull());
    const row = document.querySelector('[data-testid="activity-row"]')!;
    expect(row.getAttribute('href')).toBe('/transactions/tx');
    expect(row.textContent).toContain('Top up');
    expect(row.textContent).toContain('+S$5.00');
    expect(row.querySelector('[data-testid="activity-amount"]')?.className).toContain('text-emerald-700');
    const time = row.querySelector('time')!;
    expect(time.getAttribute('datetime')).toBe(movement.createdAt.replace('Z', '.000Z'));
    expect(time.textContent).toContain('19');
    expect(time.textContent).toContain('6:30');
    expect(time.textContent).toContain('PST');
    expect(time.textContent).not.toContain('·');
  });
  it('shows an empty state', async () => {
    request.mockResolvedValue({ ok: true, data: [] });
    mount();
    await vi.waitFor(() =>
      expect(document.querySelector('[data-testid="activity-empty"]')?.textContent).toBe('No activity yet'),
    );
  });
  it.each([
    ['BookingRequest', 2, 'Trip booking (money held)'],
    ['BookingComplete', 2, 'Ticket bought'],
    ['BookingTerminated', 0, 'Booking ended'],
    ['BookingTerminated', 1.5, 'Booking refund'],
  ])('describes %s amount %s without implying another booking milestone', async (transactionType, amount, label) => {
    request.mockResolvedValue({ ok: true, data: [{ ...movement, transactionType, amount }] });
    mount();
    await vi.waitFor(() =>
      expect(document.querySelector('[data-testid="activity-row"]')?.textContent).toContain(label),
    );
  });
  it('refreshes after the wallet balance changes without making duplicate initial requests', async () => {
    request.mockResolvedValueOnce({ ok: true, data: [] }).mockResolvedValueOnce({ ok: true, data: [movement] });
    const card = mount();
    await vi.waitFor(() => expect(document.querySelector('[data-testid="activity-empty"]')).not.toBeNull());
    expect(request).toHaveBeenCalledTimes(1);
    card.$set({ refreshKey: 'balance-changed' });
    await vi.waitFor(() => expect(document.querySelector('[data-testid="activity-row"]')).not.toBeNull());
    expect(request).toHaveBeenCalledTimes(2);
  });
  it('keeps failure local and retries the same scope', async () => {
    request.mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce({ ok: true, data: [] });
    mount('admin-viewed-user', 'viewed-wallet');
    await vi.waitFor(() => expect(document.querySelector('[data-testid="activity-error"]')).not.toBeNull());
    document.querySelector<HTMLButtonElement>('[data-testid="activity-error"] button')!.click();
    await vi.waitFor(() => expect(document.querySelector('[data-testid="activity-empty"]')).not.toBeNull());
    expect(request).toHaveBeenCalledTimes(2);
    expect(
      request.mock.calls.every(
        ([, query]) => query.userId === 'admin-viewed-user' && query.WalletId === 'viewed-wallet',
      ),
    ).toBe(true);
    expect(document.querySelector('[data-testid="activity-see-all"]')?.getAttribute('href')).toBe(
      '/transactions?userId=admin-viewed-user',
    );
  });
  it('clears the old owner and ignores its response when an admin switches users', async () => {
    let finish!: (value: unknown) => void;
    request
      .mockReturnValueOnce(
        new Promise(resolve => {
          finish = resolve;
        }),
      )
      .mockResolvedValueOnce({ ok: true, data: [{ ...movement, id: 'new-owner', amount: 2 }] });
    const card = mount('old-user', 'old-wallet');
    await vi.waitFor(() => expect(request).toHaveBeenCalledTimes(1));
    card.$set({ userId: 'new-user', walletId: 'new-wallet' });
    await vi.waitFor(() =>
      expect(document.querySelector('[data-testid="activity-row"]')?.getAttribute('href')).toBe(
        '/transactions/new-owner',
      ),
    );
    expect(request.mock.calls[0][2].signal.aborted).toBe(true);
    finish({ ok: true, data: [movement] });
    await new Promise(resolve => setTimeout(resolve, 0));
    await tick();
    expect(document.querySelector('[data-testid="activity-row"]')?.getAttribute('href')).toBe(
      '/transactions/new-owner',
    );
    expect(document.body.textContent).not.toContain('+S$5.00');
  });
  it.each(['en', 'zh', 'ms'])('renders translated empty state in %s', async locale => {
    await waitLocale(locale);
    const { page } = await import('$app/stores');
    (page as unknown as { set(value: unknown): void }).set({ data: { locale, viewerTimeZone: 'America/Los_Angeles' } });
    request.mockResolvedValue({ ok: true, data: [] });
    mount();
    await vi.waitFor(() => expect(document.querySelector('[data-testid="activity-empty"]')).not.toBeNull());
    expect(document.body.textContent).not.toContain('wallets.activity');
    expect(document.querySelector('[data-testid="activity-empty"]')?.textContent).toBe(
      { en: 'No activity yet', zh: '暂无活动', ms: 'Belum ada aktiviti' }[locale],
    );
  });
});
