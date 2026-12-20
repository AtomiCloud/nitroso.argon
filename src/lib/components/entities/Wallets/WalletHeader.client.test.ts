// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { tick } from 'svelte';
import { waitLocale } from 'svelte-i18n';

const request = vi.hoisted(() => vi.fn());
vi.mock('svelte', async () => {
  const actual = await vi.importActual<typeof import('svelte')>('svelte');
  // @ts-expect-error svelte/internal ships no type declarations
  const client = (await import('svelte/internal')) as unknown as typeof import('svelte');
  return { ...actual, onMount: client.onMount, onDestroy: client.onDestroy };
});
vi.mock('$app/stores', async () => {
  const { readable } = await import('svelte/store');
  return {
    page: readable({ data: { locale: 'en' }, url: new URL('https://example.test/wallets') }),
    navigating: readable(null),
    updated: readable(false),
  };
});
vi.mock('lottie-web', () => ({ loadAnimation: vi.fn(() => ({ setSpeed: vi.fn() })) }));
vi.mock('$app/navigation', () => ({ goto: vi.fn() }));
vi.mock('../../../../store', async () => {
  const { readable, writable } = await import('svelte/store');
  return { api: readable({ vWithdrawalDetail: request }), problem: writable(null) };
});

const { default: WalletList } = await import('../../../../routes/wallets/+page.svelte');
const { default: WalletHeader } = await import('./WalletHeader.svelte');
let component: { $destroy(): void } | null = null;
const wallet = { id: 'wallet', userId: 'u', usable: 0, withdrawReserve: 25, bookingReserve: 2 };
beforeAll(async () => {
  await waitLocale('en');
});
beforeEach(() => {
  request.mockReset();
  request.mockImplementation(async (_version, query) => ({
    ok: true,
    data: query.Status === 'Pending' ? [{ id: 'one' }] : [],
  }));
});
afterEach(() => {
  component?.$destroy();
  component = null;
  document.body.innerHTML = '';
});

describe('wallet withdrawal lookup scope', () => {
  it('renders 20 staff wallet cards with zero withdrawal requests and direct open-list links', async () => {
    const wallets = Array.from({ length: 20 }, (_, i) => ({ ...wallet, id: `w-${i}`, userId: `u-${i}` }));
    component = new WalletList({ target: document.body, props: { data: { result: ['ok', wallets] } as never } });
    await vi.waitFor(() => expect(document.querySelectorAll('[data-testid="wallet-header"]')).toHaveLength(20));
    await tick();
    expect(request).toHaveBeenCalledTimes(0);
    const links = [...document.querySelectorAll<HTMLAnchorElement>('[data-testid="wallet-outgoing"]')];
    expect(links).toHaveLength(20);
    links.forEach((link, i) => {
      expect(link.getAttribute('href')).toBe(`/withdrawals?userId=u-${i}&inProgress=true`);
      expect(link.textContent).toContain('being withdrawn');
    });
  });
  it('still resolves a single wallet header with exactly one request per open status', async () => {
    component = new WalletHeader({ target: document.body, props: { wallet, userId: 'u' } });
    await vi.waitFor(() =>
      expect(document.querySelector('[data-testid="wallet-outgoing"]')?.getAttribute('href')).toBe('/withdrawals/one'),
    );
    expect(request).toHaveBeenCalledTimes(3);
  });
});

describe('withdrawal lookup races', () => {
  it('ignores an older response when the header changes A → B → A', async () => {
    type Response = { ok: boolean; data: Array<{ id: string }> };
    let finishOld!: (value: Response) => void;
    let finishNew!: (value: Response) => void;
    const oldA = new Promise<Response>(resolve => {
      finishOld = resolve;
    });
    const newA = new Promise<Response>(resolve => {
      finishNew = resolve;
    });
    let readsA = 0;
    request.mockImplementation(async (_version, query) => {
      if (query.Status !== 'Pending') return { ok: true, data: [] };
      if (query.UserId === 'a') return ++readsA === 1 ? oldA : newA;
      return { ok: true, data: [{ id: 'b' }] };
    });
    const header = new WalletHeader({ target: document.body, props: { wallet, userId: 'a' } });
    component = header;
    await vi.waitFor(() => expect(request).toHaveBeenCalledTimes(3));
    header.$set({ userId: 'b' });
    await vi.waitFor(() =>
      expect(document.querySelector('[data-testid="wallet-outgoing"]')?.getAttribute('href')).toBe('/withdrawals/b'),
    );
    header.$set({ userId: 'a' });
    await vi.waitFor(() => expect(request).toHaveBeenCalledTimes(9));
    finishNew({ ok: true, data: [{ id: 'a-new' }] });
    await vi.waitFor(() =>
      expect(document.querySelector('[data-testid="wallet-outgoing"]')?.getAttribute('href')).toBe(
        '/withdrawals/a-new',
      ),
    );
    finishOld({ ok: true, data: [{ id: 'a-old' }] });
    await oldA;
    await new Promise(resolve => setTimeout(resolve, 0));
    await tick();
    expect(document.querySelector('[data-testid="wallet-outgoing"]')?.getAttribute('href')).toBe('/withdrawals/a-new');
  });
});
