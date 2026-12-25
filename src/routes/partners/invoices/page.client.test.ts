// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { waitLocale } from 'svelte-i18n';
import { tick } from 'svelte';
import type { InvoiceInputRowRes, InvoiceSettingsRes, PreviewInvoiceReq } from './invoices';
vi.mock('svelte', async () => {
  const actual = await vi.importActual<typeof import('svelte')>('svelte');
  // @ts-expect-error svelte/internal ships no type declarations
  const client = (await import('svelte/internal')) as unknown as typeof import('svelte');
  return { ...actual, onMount: client.onMount, onDestroy: client.onDestroy };
});
vi.mock('@auth/sveltekit/client', () => ({ signIn: vi.fn(), signOut: vi.fn() }));
// The loading animation needs a canvas, which jsdom has not. Stubbing 'lottie-web' is not enough here: this page
// mounts several loaders at once, and vitest gives the real library to an import that overlaps a stubbed one.
vi.mock('$lib/components/complex/lottie.svelte', () => import('$lib/components/ui/card/card-content.svelte'));
vi.mock('$app/stores', async () => {
  const { readable } = await import('svelte/store');
  const token = `x.${btoa(JSON.stringify({ exp: 4102444800 }))}.x`;
  return {
    page: readable({ data: { session: { access_token: token, roles: ['owner'] } } }),
    navigating: readable(null),
    updated: readable(false),
  };
});
const { default: InvoicePage } = await import('./+page.svelte');

// Made-up figures. Each month's ticket count is its own number, so a screen or a request that carries another
// month's figures is caught by the figure itself, not only by the month that was asked for.
const TICKETS: Record<string, number> = { '09-2026': 909, '10-2026': 1010, '11-2026': 1111 };
const inputsOf = (month: string): InvoiceInputRowRes => ({
  month,
  grossDeposits: 1000,
  fees: { gateway: 40, paymentMethod: 0 },
  refundFeesExcluded: 0,
  routes: [
    {
      key: 'jbw',
      direction: 1,
      tickets: TICKETS[month],
      revenue: 5000,
      terminated: { count: 0, keptRevenue: 0 },
      priority: { paid: 0, fee: 0, free: 0 },
      ktmbFare: 5,
      ktmbFareSource: 'measured',
    },
  ],
  withdrawals: { count: 0, total: 0, income: 0, withFee: 0 },
  topups: { myr: 1000, sgd: 320 },
});
const SETTINGS: InvoiceSettingsRes = {
  current: {
    marketingSharePct: 50,
    infrastructure: 300,
    recoveryPerBoost: 10,
    recoveryPerTicket: 5,
    partners: [{ suffix: 'A', name: 'ALPHA', roundingPreference: 'down' }],
  },
  upcoming: [],
  upcomingPartners: [],
};

let asked: string[] = [];
let previews: PreviewInvoiceReq[] = [];
let component: InstanceType<typeof InvoicePage> | undefined;

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

async function fakeZinc(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const url = new URL(String(input));
  if (url.pathname.endsWith('/Invoice/inputs')) {
    const month = url.searchParams.get('Month')!;
    asked.push(month);
    return json(inputsOf(month));
  }
  if (url.pathname.endsWith('/Invoice/settings')) return json(SETTINGS);
  if (url.pathname.endsWith('/Invoice/preview')) {
    previews.push(JSON.parse(String(init?.body)));
    return json({ status: 500, title: 'not needed here', type: 'x' }, 500);
  }
  return json([]);
}

const trigger = () => document.querySelector<HTMLElement>('#invoice-month')!;
const button = (name: string) =>
  [...document.querySelectorAll<HTMLButtonElement>('button')].find(b => b.textContent!.trim() === name)!;
const showsTickets = (n: number) => document.body.textContent!.includes(n.toLocaleString('en-SG'));

async function pick(label: string) {
  trigger().click();
  const option = () => document.querySelector<HTMLElement>(`[role="option"][data-label="${label}"]`);
  await vi.waitFor(() => expect(option()).not.toBeNull());
  option()!.click();
  await tick();
  await vi.waitFor(() => expect(trigger().textContent).toContain(label));
  await vi.waitFor(() => expect(button('Compute').disabled).toBe(false));
}

beforeAll(async () => {
  await waitLocale('en');
});
beforeEach(async () => {
  asked = [];
  previews = [];
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-24T04:00:00Z') });
  vi.stubGlobal('fetch', vi.fn(fakeZinc));
  Element.prototype.scrollIntoView ??= () => {};
  component = new InvoicePage({ target: document.body });
  await vi.waitFor(() => expect(button('Compute').disabled).toBe(false));
});
afterEach(async () => {
  // let the page finish loading and the closed list finish closing while the document still exists
  await vi.waitFor(() => expect(button('Compute').disabled).toBe(false));
  component?.$destroy();
  component = undefined;
  await new Promise(resolve => setTimeout(resolve, 50));
  document.body.innerHTML = '';
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('/partners/invoices month picker', () => {
  it('opens on last month with that month’s figures', () => {
    expect(trigger().textContent).toContain('November 2026');
    expect(asked).toEqual(['11-2026']);
    expect(showsTickets(1111)).toBe(true);
  });

  it('a picked month loads its own figures, not those of the month picked before it', async () => {
    await pick('October 2026');
    expect(asked).toEqual(['11-2026', '10-2026']);
    expect(showsTickets(1010)).toBe(true);
    expect(showsTickets(1111)).toBe(false);

    await pick('September 2026');
    await pick('November 2026');
    expect(asked).toEqual(['11-2026', '10-2026', '09-2026', '11-2026']);
    expect(showsTickets(1111)).toBe(true);
  });

  it('Compute after a month change sends the picked month’s figures', async () => {
    await pick('October 2026');
    button('Compute').click();
    await vi.waitFor(() => expect(previews).toHaveLength(1));
    expect(previews[0].period.monthName).toBe('October 2026');
    expect(previews[0].routes.map(r => r.tickets)).toEqual([1010]);
  });

  it('Reload asks for the picked month again', async () => {
    await pick('October 2026');
    asked = [];
    button('Reload').click();
    await vi.waitFor(() => expect(asked).toEqual(['10-2026']));
  });
});
