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

// Made-up figures.
const inputsOf = (month: string): InvoiceInputRowRes => ({
  month,
  grossDeposits: 1000,
  fees: { gateway: 40, paymentMethod: 0 },
  refundFeesExcluded: 0,
  routes: [
    {
      key: 'jbw',
      direction: 1,
      tickets: 1000,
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

let gathered = 0;
let previews: PreviewInvoiceReq[] = [];
let component: InstanceType<typeof InvoicePage> | undefined;

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

async function fakeZinc(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const url = new URL(String(input));
  if (url.pathname.endsWith('/Invoice/inputs')) {
    gathered += 1;
    return json(inputsOf(url.searchParams.get('Month')!));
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

async function pick(label: string) {
  trigger().click();
  const option = () => document.querySelector<HTMLElement>(`[role="option"][data-label="${label}"]`);
  await vi.waitFor(() => expect(option()).not.toBeNull());
  option()!.click();
  await tick();
  await vi.waitFor(() => expect(trigger().textContent).toContain(label));
  await vi.waitFor(() => expect(button('Compute').disabled).toBe(false));
}

const box = () =>
  [...document.querySelectorAll<HTMLLabelElement>('label')]
    .find(l => l.textContent!.includes('Charge the partners for out-of-system sales'))!
    .querySelector<HTMLInputElement>('input[type="checkbox"]')!;
const field = (id: string) => document.querySelector<HTMLInputElement>(`#${id}`);

async function type(id: string, value: string) {
  const el = field(id)!;
  el.value = value;
  el.dispatchEvent(new Event('input', { bubbles: true }));
  await tick();
}
async function chargeRecovery(boosts: string, tickets: string) {
  box().click();
  await tick();
  await type('inv-rec-boosts', boosts);
  await type('inv-rec-tickets', tickets);
}
/** Runs once the month was gathered again and can be computed. */
async function regathered(action: () => void) {
  const before = gathered;
  action();
  await vi.waitFor(() => expect(gathered).toBeGreaterThan(before));
  await vi.waitFor(() => expect(button('Compute').disabled).toBe(false));
}
/** The recovery the next request carries: Compute, the document, Save draft and Issue all send this one. */
async function sentRecovery() {
  const before = previews.length;
  button('Compute').click();
  await vi.waitFor(() => expect(previews).toHaveLength(before + 1));
  await vi.waitFor(() => expect(button('Compute').disabled).toBe(false));
  return previews[before].partnerRecovery;
}

beforeAll(async () => {
  await waitLocale('en');
});
beforeEach(async () => {
  gathered = 0;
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

describe('/partners/invoices recovery', () => {
  it('sends the recovery that was typed', async () => {
    expect(await sentRecovery()).toBeNull();
    await chargeRecovery('2', '7');
    expect(await sentRecovery()).toMatchObject({ freeBoosts: 2, tickets: 7 });
  });

  it('Reload clears the recovery on screen, as it clears it in the request', async () => {
    await chargeRecovery('2', '7');
    await regathered(() => button('Reload').click());
    expect(await sentRecovery()).toBeNull();
    expect(box().checked).toBe(false);
    expect(field('inv-rec-tickets')).toBeNull();

    // ticking it again starts from zero, not from the numbers typed before
    box().click();
    await tick();
    expect([field('inv-rec-boosts')!.value, field('inv-rec-tickets')!.value]).toEqual(['0', '0']);
    expect(await sentRecovery()).toMatchObject({ freeBoosts: 0, tickets: 0 });
  });

  it('another month starts without the recovery of the month before', async () => {
    await chargeRecovery('2', '7');
    await regathered(() => void pick('October 2026'));
    expect(await sentRecovery()).toBeNull();
    expect(box().checked).toBe(false);
  });

  it('saving a KTMB fare keeps the recovery, on screen and in the request', async () => {
    await chargeRecovery('2', '7');
    await type('fare-cost', '6');
    await regathered(() => button('Save override').click());
    expect(box().checked).toBe(true);
    expect(field('inv-rec-tickets')!.value).toBe('7');
    expect(await sentRecovery()).toMatchObject({ freeBoosts: 2, tickets: 7 });
  });
});
