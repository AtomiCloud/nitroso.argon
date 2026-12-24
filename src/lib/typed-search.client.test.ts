// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { tick } from 'svelte';
import type { Writable } from 'svelte/store';
import { waitLocale } from 'svelte-i18n';
import html from '../app.html?raw';

const m = vi.hoisted(() => ({
  goto: vi.fn(),
  invalidate: vi.fn(),
  request: vi.fn(),
  page: null as unknown as Writable<unknown>,
}));
vi.mock('$app/navigation', () => ({
  goto: m.goto,
  invalidate: m.invalidate,
  invalidateAll: vi.fn(),
  afterNavigate: vi.fn(),
}));
vi.mock('$app/stores', async () => {
  const { writable } = await import('svelte/store');
  m.page = writable<unknown>(null);
  return { page: m.page, navigating: writable(null), updated: writable(false) };
});
vi.mock('lottie-web', () => ({ loadAnimation: vi.fn(() => ({ setSpeed: vi.fn(), destroy: vi.fn() })) }));
vi.mock('../store', async () => {
  const { writable } = await import('svelte/store');
  const never = new Proxy({}, { get: () => () => new Promise(() => {}) });
  return {
    api: writable(never),
    problem: writable(null),
    NewApi: () => ({
      vAdminWithdrawalsListDetail: m.request,
      vTransactionDetail: m.request,
      vDiscountDetail: m.request,
      vWalletDetail: m.request,
    }),
  };
});

import '$lib/i18n';
const { typedFilter, TYPED_FILTERS } = await import('./typed-filters');
const pages = {
  withdrawals: [await import('../routes/withdrawals/+page.svelte'), await import('../routes/withdrawals/+page')],
  transactions: [await import('../routes/transactions/+page.svelte'), await import('../routes/transactions/+page')],
  discounts: [await import('../routes/discounts/+page.svelte'), await import('../routes/discounts/+page')],
  wallets: [await import('../routes/wallets/+page.svelte'), await import('../routes/wallets/+page')],
} as const;
const { default: PayoutReceiptLink } = await import('$lib/components/entities/Withdrawals/PayoutReceiptLink.svelte');

type Comp = { $destroy(): void; snapshot: { capture(): unknown; restore(kept: unknown): void } };
const mounted: Comp[] = [];
const mount = (component: unknown, props: Record<string, unknown>) => {
  const c = new (component as new (o: { target: Element; props: unknown }) => Comp)({ target: document.body, props });
  mounted.push(c);
  return c;
};
const open = (name: keyof typeof pages, query = '') => {
  m.page.set({
    url: new URL(`https://shop.test/${name}${query}`),
    data: { locale: 'en', session: { roles: ['admin'] }, user: null },
  });
  const admin = name === 'withdrawals' ? { admin: ['ok', { total: 0, rows: [] }] } : {};
  return mount(pages[name][0].default, { data: { result: ['ok', []], pageNumber: 1, hasMore: false, ...admin } });
};
const type = async (value: string) => {
  const input = document.querySelector<HTMLInputElement>('input')!;
  input.value = value;
  input.dispatchEvent(new Event('input', { bubbles: true }));
  await tick();
};
const load = async (name: keyof typeof pages, query = '') => {
  const depends = vi.fn();
  await (pages[name][1].load as (e: unknown) => Promise<unknown>)({
    parent: async () => ({ session: { roles: ['admin'] }, locale: 'en' }),
    url: new URL(`https://shop.test/${name}${query}`),
    fetch: vi.fn(),
    depends,
  });
  expect(depends).toHaveBeenCalledWith(TYPED_FILTERS);
  return m.request.mock.lastCall![1];
};

beforeAll(async () => {
  await waitLocale('en');
});
beforeEach(() => {
  for (const f of [m.goto, m.invalidate]) f.mockReset().mockResolvedValue(undefined);
  m.request.mockReset().mockResolvedValue({ ok: true, data: [] });
});
afterEach(() => {
  mounted.splice(0).forEach(c => c.$destroy());
  document.body.innerHTML = '';
});

describe.each([
  ['withdrawals', 'withdrawal', 'Q'],
  ['transactions', 'transaction', 'Search'],
  ['discounts', 'discount', 'Search'],
  ['wallets', 'wallet', 'UserId'],
] as const)('the search box on %s', (name, key, asked) => {
  it('filters the list and leaves the text out of the address', async () => {
    open(name);
    await type('+65 0000 0077');
    // the withdrawals box waits until the typing stops
    await vi.waitFor(() => expect(m.goto.mock.calls.length + m.invalidate.mock.calls.length).toBe(1));
    expect((await load(name))[asked]).toBe('+65 0000 0077');
    expect(JSON.stringify(m.goto.mock.calls)).not.toMatch(/0077|search/);
  });

  it('comes back after a reload or Back, and is forgotten on leaving', async () => {
    const before = open(name);
    await type('+65 0000 0077');
    await vi.waitFor(() => expect(typedFilter(key)).toBe('+65 0000 0077'));
    const kept = JSON.parse(JSON.stringify(before.snapshot.capture()));
    before.$destroy();
    mounted.pop();
    expect(typedFilter(key)).toBe('');
    document.body.innerHTML = '';
    m.invalidate.mockClear();

    const after = open(name);
    after.snapshot.restore(kept);
    await tick();
    expect(document.querySelector('input')!.value).toBe('+65 0000 0077');
    expect(m.invalidate).toHaveBeenCalledWith(TYPED_FILTERS);
    expect((await load(name))[asked]).toBe('+65 0000 0077');
  });
});

it.each(['click', 'auxclick'])('a receipt button is a real link whose %s goes no further', type => {
  mount(PayoutReceiptLink, { url: 'https://files.test/made-up.pdf?key=made-up' });
  const outside = vi.fn();
  document.addEventListener(type, outside);
  const link = document.querySelector('a')!;
  const click = new MouseEvent(type, { bubbles: true, cancelable: true });
  link.dispatchEvent(click);
  document.removeEventListener(type, outside);
  expect(link.href).toBe('https://files.test/made-up.pdf?key=made-up');
  expect(outside).not.toHaveBeenCalled();
  expect(click.defaultPrevented).toBe(false);
});

it('every receipt link keeps its click to itself', () => {
  const sources = import.meta.glob('./components/entities/Withdrawals/**/*.svelte', { as: 'raw', eager: true });
  const links = Object.values(sources).flatMap(s => s.match(/<a [^>]*target="_blank"[^>]*>/g) ?? []);
  expect(links.length).toBeGreaterThanOrEqual(5);
  for (const l of links) expect(l).toContain('use:keepLink');
});

describe('address clean-up in the page head', () => {
  const script = html.match(/<script id="typed-search-address"[^>]*>([\s\S]*?)<\/script>/)![1];
  // Test-only execution of the actual template against isolated browser interfaces.
  const execute = new Function('location', 'history', 'document', 'addEventListener', script);
  const at = (path: string) => `https://shop.test${path}`;
  const run = (path: string, referrer = '') => {
    const location = { href: at(path) };
    const replaceState = vi.fn((_state, _title, to) => (location.href = to));
    const document = { referrer };
    const listeners: Record<string, () => void> = {};
    execute(location, { state: null, replaceState }, document, (type: string, f: () => void) => (listeners[type] = f));
    return { location, document, replaceState, listeners };
  };

  it.each([
    ['/withdrawals?userId=a&search=%2B65+0000+0077&page=2', '/withdrawals?userId=a&page=2'],
    ['/transactions?userId=a&search=Made+Up', '/transactions?userId=a'],
    ['/discounts/?search=made&matchMode=All', '/discounts/?matchMode=All'],
    ['/wallets?search=made', '/wallets'],
    ['/payments/search?ref=int_madeup', '/payments/search'],
  ])('%s: on arrival, on Back / Forward and as the previous page', (from, to) => {
    expect(run(from).location.href).toBe(at(to));

    const { location, listeners } = run('/');
    location.href = at(from);
    listeners.popstate();
    expect(location.href).toBe(at(to));

    expect(run('/', at(from)).document.referrer).toBe(at(to));
  });

  it.each(['/withdrawals?userId=a', '/withdrawals/w-1?search=x', '/'])('leaves %s alone', p => {
    const { replaceState, document, listeners } = run(p, at(p));
    listeners.popstate();
    expect(replaceState).not.toHaveBeenCalled();
    expect(document.referrer).toBe(at(p));
  });

  it('runs before the scripts that are told the address', () => {
    expect(html.indexOf('typed-search-address')).toBeLessThan(html.indexOf('<script src='));
    expect(html.indexOf('typed-search-address')).toBeLessThan(html.indexOf('<script async'));
  });
});
