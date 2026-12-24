// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { tick } from 'svelte';
import { writable } from 'svelte/store';
import { waitLocale } from 'svelte-i18n';
import html from '../app.html?raw';

const m = vi.hoisted(() => ({
  goto: vi.fn(),
  invalidate: vi.fn(),
  request: vi.fn(),
  page: null as unknown as ReturnType<typeof writable<unknown>>,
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
vi.mock('../store', async () => {
  const { writable } = await import('svelte/store');
  const never = new Proxy({}, { get: () => () => new Promise(() => {}) });
  return {
    api: writable(never),
    problem: writable(null),
    NewApi: () => ({ vUserDetail: m.request, vPassengerDetail: m.request, vBookingDetail: m.request }),
  };
});

import '$lib/i18n';
const { applyFilters, restoreTypedFilters, setTypedFilters, typedFilter, TYPED_FILTERS } = await import(
  './typed-filters'
);
const pages = {
  bookings: [await import('../routes/bookings/+page.svelte'), await import('../routes/bookings/+page')],
  users: [await import('../routes/users/+page.svelte'), await import('../routes/users/+page')],
  passengers: [await import('../routes/passengers/+page.svelte'), await import('../routes/passengers/+page')],
} as const;
const { default: ViewTicket } = await import('$lib/components/entities/Bookings/ViewTicket.svelte');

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
    data: { locale: 'en', session: { roles: ['admin'] }, user: { principal: { id: 'staff' } } },
  });
  return mount(pages[name][0].default, { data: { result: ['ok', []], page: 1, sortBy: '', hasMore: false } });
};
const type = async (placeholder: RegExp, value: string) => {
  const input = [...document.querySelectorAll('input')].find(i => placeholder.test(i.placeholder))!;
  input.value = value;
  input.dispatchEvent(new Event('input', { bubbles: true }));
  await tick();
};
const load = async (name: keyof typeof pages, query = '') => {
  const depends = vi.fn();
  const event = {
    parent: async () => ({ session: {}, locale: 'en' }),
    url: new URL(`https://shop.test/${name}${query}`),
    fetch: vi.fn(),
    depends,
  };
  await (pages[name][1].load as (e: unknown) => Promise<unknown>)(event);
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
  ['bookings', /passenger name/i, 'passengerName', 'PassengerName'],
  ['bookings', /passport/i, 'passportNumber', 'PassportNumber'],
  ['users', /e-?mail/i, 'email', 'Email'],
  ['users', /username/i, 'username', 'Username'],
  ['passengers', /search/i, 'passenger', 'Name'],
] as const)('typing in the %s list (%s)', (name, box, key, asked) => {
  it('filters the list and leaves the value out of the address', async () => {
    open(name);
    await type(box, 'Made Up 77');
    expect((await load(name))[asked]).toBe('Made Up 77');
    expect(m.goto.mock.calls.length + m.invalidate.mock.calls.length).toBe(1);
    expect(JSON.stringify(m.goto.mock.calls)).not.toMatch(/Made|77/);
  });

  it('comes back after a reload or Back, and is forgotten on leaving', async () => {
    const before = open(name);
    await type(box, 'Made Up 77');
    const kept = JSON.parse(JSON.stringify(before.snapshot.capture()));
    before.$destroy();
    mounted.pop();
    expect(typedFilter(key)).toBe('');
    document.body.innerHTML = '';
    m.invalidate.mockClear();

    const after = open(name);
    after.snapshot.restore(kept);
    await tick();
    expect([...document.querySelectorAll('input')].map(i => i.value)).toContain('Made Up 77');
    expect(m.invalidate).toHaveBeenCalledWith(TYPED_FILTERS);
    expect((await load(name))[asked]).toBe('Made Up 77');
  });
});

describe('typed filters', () => {
  it('keep the other filters in the address, so those links still work', async () => {
    expect(await load('bookings', '?userId=buyer-1&status=Completed')).toMatchObject({
      UserId: 'buyer-1',
      Status: 'Completed',
      PassengerName: '',
    });
  });

  it('reload in place when the address stays the same, and navigate when it changes', async () => {
    const here = new URL('https://shop.test/bookings?userId=a');
    await applyFilters(here, 'userId=a', { passengerName: 'x' });
    expect([m.goto.mock.calls.length, m.invalidate.mock.calls.length]).toEqual([0, 1]);
    await applyFilters(here, 'userId=b', { passengerName: 'x' });
    expect(m.goto).toHaveBeenCalledWith('?userId=b', { keepFocus: true, noScroll: true });
    setTypedFilters({ passengerName: '' });
  });

  it('do not reload the list for a snapshot that changes nothing', async () => {
    await restoreTypedFilters({ passengerName: '', passportNumber: '' });
    expect(m.invalidate).not.toHaveBeenCalled();
  });
});

it.each(['click', 'auxclick'])('the ticket button is a real link whose %s goes no further', type => {
  mount(ViewTicket, { link: 'https://files.test/made-up.pdf?key=made-up' });
  const outside = vi.fn();
  document.addEventListener(type, outside);
  const link = document.querySelector('a')!;
  expect(link.href).toBe('https://files.test/made-up.pdf?key=made-up');
  const click = new MouseEvent(type, { bubbles: true, cancelable: true });
  link.dispatchEvent(click);
  document.removeEventListener(type, outside);
  expect(outside).not.toHaveBeenCalled();
  expect(click.defaultPrevented).toBe(false);
});

it('every ticket link is that button', () => {
  const sources = import.meta.glob('./components/entities/Bookings/*.svelte', { as: 'raw', eager: true });
  const uses = Object.values(sources).flatMap(s => s.match(/<[^<>]*=\{[\w.]*ticketLink\}[^<>]*>/gi) ?? []);
  expect(uses.length).toBeGreaterThanOrEqual(3);
  for (const u of uses) expect(u).toMatch(/^<ViewTicket /);
});

describe('address clean-up in the page head', () => {
  const script = html.match(/<script id="typed-filters-address"[^>]*>([\s\S]*?)<\/script>/)![1];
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
    ['/bookings?userId=a&passengerName=Made+Up&passportNumber=X0&page=2', '/bookings?userId=a&page=2'],
    ['/passengers?userId=a&search=Made+Up', '/passengers?userId=a'],
    ['/users/?email=a%40b.test&username=made&userId=a', '/users/?userId=a'],
  ])('%s: on arrival, on Back / Forward and as the previous page', (from, to) => {
    expect(run(from).location.href).toBe(at(to));

    const { location, listeners } = run('/');
    location.href = at(from);
    listeners.popstate();
    expect(location.href).toBe(at(to));

    expect(run('/', at(from)).document.referrer).toBe(at(to));
  });

  it.each(['/bookings?userId=a', '/bookings/b-1?search=x', '/'])('leaves %s alone', p => {
    const { replaceState, document, listeners } = run(p, at(p));
    listeners.popstate();
    expect(replaceState).not.toHaveBeenCalled();
    expect(document.referrer).toBe(at(p));
  });

  it('runs before the scripts that are told the address', () => {
    expect(html.indexOf('typed-filters-address')).toBeLessThan(html.indexOf('<script src='));
    expect(html.indexOf('typed-filters-address')).toBeLessThan(html.indexOf('<script async'));
  });
});
