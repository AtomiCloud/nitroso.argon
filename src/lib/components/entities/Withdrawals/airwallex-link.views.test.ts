// @vitest-environment jsdom
/**
 * "Open in Airwallex" in the REAL views (reviewer ask on PR 521): the admin pieces panel shows it for a PayNow
 * transfer and never for a card leg; the customer's own status page never shows it, even with a PayNow transfer
 * id on the data; the old (legacy) payout line shows it only when its caller says admin.
 */
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { waitLocale } from 'svelte-i18n';
import {
  sampleCardLeg,
  samplePayNowLeg,
  samplePrincipal,
  sampleWithdrawal,
  WID,
  SOURCE_REF,
  failedPayout,
} from '$lib/api/pieces-mock/fixtures';
import type { WithdrawalPayoutRes, WithdrawalRes } from '$lib/api/core/data-contracts';

vi.mock('svelte', async () => {
  const actual = await vi.importActual<typeof import('svelte')>('svelte');
  // @ts-expect-error svelte/internal has no type declarations
  const client = await import('svelte/internal');
  return { ...actual, onMount: client.onMount, onDestroy: client.onDestroy };
});
vi.mock('$app/stores', async () => {
  const { readable } = await import('svelte/store');
  return {
    page: readable({ data: { locale: 'en', viewerTimeZone: 'America/Los_Angeles', session: { roles: ['admin'] } } }),
    navigating: readable(null),
    updated: readable(false),
  };
});
vi.mock('$app/navigation', () => ({ invalidateAll: vi.fn() }));
vi.mock('svelte-sonner', () => ({ toast: { info: vi.fn(), error: vi.fn() } }));
vi.mock('../../../../store', async () => {
  const { readable } = await import('svelte/store');
  return { api: readable({}) };
});

const { default: Customer } = await import('./CustomerWithdrawalStatus.svelte');
const { default: Admin } = await import('./pieces/AdminWithdrawal.svelte');
const { default: PayoutStatus } = await import('./PayoutStatus.svelte');

type Mountable = new (options: { target: Element; props: unknown }) => { $destroy(): void };
const mounted: { $destroy(): void }[] = [];
const mount = (C: unknown, props: Record<string, unknown>) => {
  const c = new (C as Mountable)({ target: document.body, props });
  mounted.push(c);
  return c;
};
const links = () => [...document.querySelectorAll<HTMLAnchorElement>('a[data-testid="open-in-airwallex"]')];
const anyAirwallex = () => document.body.innerHTML.includes('airwallex.com');

const TRANSFER = '17830b91-93ef-4e25-ad8a-673932b2594a';
const inFlight: WithdrawalPayoutRes = {
  ...failedPayout,
  transferId: TRANSFER,
  confirmationNumber: TRANSFER,
  gatewayStatus: 'PROCESSING',
  lastError: null,
  definitivelyFailed: false,
};

const payNow = (): WithdrawalRes =>
  sampleWithdrawal(samplePrincipal(WID.singlePayNow, { status: { status: 'Processing' }, source: SOURCE_REF.payNow }), [
    samplePayNowLeg({ status: 'Processing', payout: inFlight, executable: false }),
  ]);
// a card leg that (wrongly or in future) carries a transfer id must still never get the link
const card = (): WithdrawalRes =>
  sampleWithdrawal(
    samplePrincipal(
      WID.singleCard,
      { status: { status: 'Processing' }, source: SOURCE_REF.visa },
      { gross: 20, phone: null },
    ),
    [sampleCardLeg({ status: 'Processing', payout: inFlight })],
  );

beforeAll(() => waitLocale('en'));
afterEach(() => {
  mounted.splice(0).forEach(c => c.$destroy());
  document.body.innerHTML = '';
});

describe('Open in Airwallex in the real views', () => {
  it('admin pieces panel: a PayNow transfer gets the link, beside its Transfer ID, in the Admin details box', () => {
    mount(Admin, { withdrawal: payNow(), onRefreshLive: vi.fn() });
    const found = links();
    expect(found).toHaveLength(1);
    const a = found[0];
    expect(a.closest('[data-testid="leg-diagnostics"]')?.textContent).toContain(TRANSFER);
    expect(a.target).toBe('_blank');
    expect(a.rel).toBe('noopener noreferrer');
    const url = new URL(a.href);
    expect(url.searchParams.get('search')).toBe(WID.singlePayNow.slice(0, 8));
    expect(url.searchParams.get('tab')).toBe('single');
    expect(url.searchParams.has('transferId')).toBe(false);
  });

  it('admin pieces panel: a card leg never gets the link, even with a transfer id on it', () => {
    mount(Admin, { withdrawal: card(), onRefreshLive: vi.fn() });
    // control: the Admin details box with the Transfer ID IS on screen, only the link is withheld
    expect(document.querySelector('[data-testid="leg-diagnostics"]')?.textContent).toContain(TRANSFER);
    expect(links()).toHaveLength(0);
    expect(anyAirwallex()).toBe(false);
  });

  it("customer's own status page: no link, although the data carries a PayNow transfer id", () => {
    mount(Customer, { withdrawal: payNow() });
    expect(links()).toHaveLength(0);
    expect(anyAirwallex()).toBe(false);
  });

  it('legacy payout line: link only when the caller says admin', () => {
    const legacy = samplePrincipal(WID.legacy, {
      status: { status: 'Processing' },
      flow: 'Legacy',
      record: { amount: 20, method: 'PayNow', payNowNumber: '+65-91234567' },
      payout: inFlight,
    });
    mount(PayoutStatus, { withdrawal: legacy, admin: false });
    expect(document.body.textContent).toContain(TRANSFER);
    expect(links()).toHaveLength(0);
    mounted.splice(0).forEach(c => c.$destroy());
    document.body.innerHTML = '';
    mount(PayoutStatus, { withdrawal: legacy, admin: true });
    expect(links()).toHaveLength(1);
    expect(new URL(links()[0].href).searchParams.get('search')).toBe(WID.legacy.slice(0, 8));
  });
});
