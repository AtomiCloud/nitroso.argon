// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { tick } from 'svelte';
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
import { formatEventDate } from '$lib/i18n';
import { DAY_MS } from './waiting';
import type { WithdrawalRes } from '$lib/api/core/data-contracts';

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
const NOW = Date.parse('2026-12-20T07:30:00Z'); // Pacific day differs from UTC
const mounted: { $destroy(): void }[] = [];
const mount = (admin: boolean, withdrawal: WithdrawalRes) => {
  const C = (admin ? Admin : Customer) as unknown as new (options: { target: Element; props: unknown }) => {
    $destroy(): void;
    $set(props: { withdrawal?: WithdrawalRes; onRefreshLive?: (() => void) | null }): void;
  };
  const c = new C({ target: document.body, props: { withdrawal, ...(admin ? { onRefreshLive: vi.fn() } : {}) } });
  mounted.push(c);
  return c;
};
const card = (ages = [3_600_000]): WithdrawalRes =>
  sampleWithdrawal(
    samplePrincipal(
      WID.singleCard,
      { status: { status: 'Processing' }, source: { key: 'card', kind: 'card' } },
      { gross: 20 * ages.length, phone: null },
    ),
    ages.map((age, i) =>
      sampleCardLeg({
        id: `card-${i}`,
        status: 'Processing',
        refund: {
          paymentIntentId: `pi-${i}`,
          airwallexRefundId: `ref-${i}`,
          amount: 20,
          status: 'Created',
          createdAt: new Date(NOW - age).toISOString(),
        },
      }),
    ),
  );
const text = () => document.body.textContent ?? '';
beforeAll(() => waitLocale('en'));
beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
});
afterEach(() => {
  mounted.splice(0).forEach(c => c.$destroy());
  document.body.innerHTML = '';
  vi.useRealTimers();
});

describe.each([false, true])('waiting UI, admin=%s', admin => {
  it('starts a short wait when approval follows a long Pending period', async () => {
    const w = sampleWithdrawal(samplePrincipal(WID.singlePayNow, { source: SOURCE_REF.payNow }, { gross: 26 }), [
      samplePayNowLeg(),
    ]);
    const c = mount(admin, w);
    await vi.advanceTimersByTimeAsync(20 * 60_000);
    w.principal.status.status = 'Processing';
    w.legs![0].status = 'Processing';
    w.legs![0].payout = {
      ...failedPayout,
      gatewayStatus: 'PROCESSING',
      transferId: 'tr_waiting',
      confirmationNumber: 'tr_waiting',
      definitivelyFailed: false,
      lastError: null,
    };
    c.$set({ withdrawal: w });
    await tick();
    await vi.advanceTimersByTimeAsync(30_000);
    await tick();
    expect(text()).toContain('Usually arrives within a minute');
    expect(text()).not.toContain('taking longer than usual');
  });
  it('an hour-old card refund has a clock, a bank window, viewer dates, no spinner or refresh prompt', async () => {
    mount(admin, card());
    await tick();
    expect(text()).toContain(admin ? 'Card refund sent to Airwallex' : 'Card refund sent.');
    expect(text()).toContain(`It can take up to 15 days to arrive, depending on ${admin ? 'the' : 'your'} bank.`);
    expect(document.querySelector('.animate-spin')).toBeNull();
    expect(document.querySelector('[data-testid="waiting-prompt"]')).toBeNull();
    expect(document.querySelector('[data-testid="approval-refresh"]')).toBeNull();
    const at = new Date(NOW - 3_600_000).toISOString();
    expect(document.querySelector('[data-testid="sent-on"] time')?.textContent).toBe(
      `Sent on ${formatEventDate(at, 'en', 'America/Los_Angeles')}`,
    );
    expect(document.querySelector('[data-testid="expected-by"] time')?.getAttribute('datetime')).toBe(
      new Date(Date.parse(at) + 15 * DAY_MS).toISOString(),
    );
    expect(document.querySelector('[data-testid="expected-by"] time')?.textContent).toBe(
      `Expected by about ${formatEventDate(new Date(Date.parse(at) + 15 * DAY_MS).toISOString(), 'en', 'America/Los_Angeles')}`,
    );
  });
  it('fourteen days later keeps the card refund calm without a contact prompt', async () => {
    mount(admin, card([14 * DAY_MS]));
    await tick();
    expect(text()).toContain('It can take up to 15 days to arrive');
    expect(document.querySelector('[data-testid="waiting-prompt"]')).toBeNull();
    expect(document.querySelector('.animate-spin')).toBeNull();
  });
  it('sixteen days later shows the appropriate contact prompt', async () => {
    mount(admin, card([16 * DAY_MS]));
    await tick();
    expect(text()).toContain(admin ? 'Still not arrived? Check with Airwallex' : 'Still not arrived? Contact us');
    expect(document.querySelector('.animate-spin')).toBeNull();
    if (admin) {
      expect(document.querySelector('[data-testid="approval-refresh"]')).toBeNull();
      expect(document.querySelector('[data-testid="resync"]')).not.toBeNull();
    } else
      expect(document.querySelector('[data-testid="waiting-prompt"]')?.getAttribute('href')).toBe('#support-heading');
  });
  it('two refunds keep their own sent and expected dates', async () => {
    mount(admin, card([3_600_000, 2 * DAY_MS]));
    await tick();
    const dates = [...document.querySelectorAll('[data-testid="expected-by"] time')].map(e =>
      e.getAttribute('datetime'),
    );
    expect(dates).toEqual([3_600_000, 2 * DAY_MS].map(age => new Date(NOW - age + 15 * DAY_MS).toISOString()));
  });
  it('PayNow spins at 30 seconds then becomes static at 20 minutes, with a prompt and no invented date', async () => {
    const w = sampleWithdrawal(
      samplePrincipal(WID.singlePayNow, { status: { status: 'Processing' }, source: SOURCE_REF.payNow }, { gross: 26 }),
      [
        samplePayNowLeg({
          status: 'Processing',
          payout: {
            ...failedPayout,
            gatewayStatus: 'PROCESSING',
            transferId: 'tr_waiting',
            confirmationNumber: 'tr_waiting',
            definitivelyFailed: false,
            lastError: null,
          },
        }),
      ],
    );
    const c = mount(admin, w);
    await vi.advanceTimersByTimeAsync(30_000);
    await tick();
    expect(text()).toContain('Usually arrives within a minute');
    expect(document.querySelector('.animate-spin')).not.toBeNull();
    expect(document.querySelector('[data-testid="waiting-prompt"]')).toBeNull();
    await vi.advanceTimersByTimeAsync(19.5 * 60_000);
    await tick();
    expect(text()).toContain('taking longer than usual');
    expect(document.querySelector('.animate-spin')).toBeNull();
    expect(document.querySelector('[data-testid="waiting-prompt"]')).not.toBeNull();
    expect(document.querySelector('[data-testid="expected-by"]')).toBeNull();
    expect(document.querySelector('[data-testid="sent-on"]')).toBeNull();
    if (admin) {
      // Re-reading status can replace the Action notice. Its clock must agree
      // with the still-mounted leg, rather than starting another short spinner.
      c.$set({ onRefreshLive: null });
      await tick();
      c.$set({ onRefreshLive: vi.fn() });
      await tick();
      expect(document.querySelector('[data-testid="approval-notice"] .animate-spin')).toBeNull();
      expect(document.querySelector('[data-testid="approval-notice"]')?.textContent).toContain(
        'taking longer than usual',
      );
    }
  });
  it('completed keeps its existing final state', async () => {
    const w = card();
    w.principal.status.status = 'Completed';
    w.legs![0].status = 'Completed';
    w.legs![0].refund!.status = 'Settled';
    mount(admin, w);
    await tick();
    expect(document.querySelector('[data-testid="waiting-status"]')).toBeNull();
    expect(document.querySelector('.animate-spin')).toBeNull();
    expect(text()).toContain(admin ? 'Completed' : 'Refunded');
  });
});
