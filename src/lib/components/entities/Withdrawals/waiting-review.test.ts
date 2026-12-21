// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { tick } from 'svelte';
import { waitLocale } from 'svelte-i18n';
import type { WithdrawalRes } from '$lib/api/core/data-contracts';
import {
  sampleCardLeg,
  samplePayNowLeg,
  samplePrincipal,
  sampleWithdrawal,
  failedPayout,
  SOURCE_REF,
  WID,
} from '$lib/api/pieces-mock/fixtures';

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
  return {
    api: readable({
      vWithdrawalDetail2: vi.fn(async () => {
        throw Object.assign(new Error('refused'), { status: 403 });
      }),
      vWithdrawalReconcileCreate: vi.fn(async () => ({ ok: true })),
    }),
  };
});
const { default: Withdrawal } = await import('./Withdrawal.svelte');
const { default: Customer } = await import('./CustomerWithdrawalStatus.svelte');
const { default: Admin } = await import('./pieces/AdminWithdrawal.svelte');
const { default: PayoutStatus } = await import('./PayoutStatus.svelte');
const NOW = Date.parse('2026-12-20T07:30:00Z'),
  DAY = 86_400_000;
type Comp = { $destroy(): void };
const mounted: Comp[] = [];
const mount = (C: unknown, props: Record<string, unknown>) => {
  const c = new (C as new (o: { target: Element; props: unknown }) => Comp)({ target: document.body, props });
  mounted.push(c);
  return c;
};
const text = () => document.body.textContent ?? '';
const flush = async () => {
  await vi.advanceTimersByTimeAsync(0);
  await tick();
};
function cards(ages = [3_600_000]): WithdrawalRes {
  return sampleWithdrawal(
    samplePrincipal(
      WID.singleCard,
      {
        status: { status: 'Processing' },
        source: { key: 'card', kind: 'card' },
        createAt: new Date(NOW - 12 * DAY).toISOString(),
      },
      { gross: 20 * ages.length, phone: null },
    ),
    ages.map((age, i) =>
      sampleCardLeg({
        id: `review-card-${i}`,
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
}
function payNow(gatewayStatus = 'PROCESSING'): WithdrawalRes {
  return sampleWithdrawal(
    samplePrincipal(WID.singlePayNow, { status: { status: 'Processing' }, source: SOURCE_REF.payNow }, { gross: 26 }),
    [
      samplePayNowLeg({
        status: 'Processing',
        payout: {
          ...failedPayout,
          gatewayStatus,
          transferId: 'tr_review',
          confirmationNumber: 'tr_review',
          definitivelyFailed: false,
          lastError: null,
        },
      }),
    ],
  );
}
beforeAll(() => waitLocale('en'));
beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
});
afterEach(() => {
  mounted.splice(0).forEach(c => c.$destroy());
  document.body.innerHTML = '';
  sessionStorage.clear();
  vi.useRealTimers();
});

describe('independent review regressions', () => {
  it('a refused first live read of a confirmed legacy card refund stays quiet', async () => {
    const w = cards();
    w.principal.flow = 'Legacy';
    w.principal.record.method = 'CardRefund';
    w.refunds = [w.legs![0].refund!];
    w.legs = [];
    mount(Withdrawal, { withdrawal: w, admin: true });
    await vi.advanceTimersByTimeAsync(3_000);
    await tick();
    expect(document.querySelector('[data-testid=live-stalled]')).not.toBeNull();
    expect(document.querySelector('[data-testid=reconcile-now]')).not.toBeNull();
    expect(document.querySelector('[data-testid=live-refresh]')).toBeNull();
    expect(text()).not.toContain('Refresh now');
  });
  it('a gateway-confirmed refund has a sent step even when its date is invalid', async () => {
    const w = cards();
    w.legs![0].refund!.createdAt = 'invalid';
    mount(Customer, { withdrawal: w });
    await flush();
    const sent = document.querySelector('[data-step=sent]');
    expect(sent?.getAttribute('data-state')).toBe('done');
    expect(sent?.textContent).toContain('Refund sent');
    expect(sent?.querySelector('time')).toBeNull();
    expect(document.querySelector('[data-testid=sent-on]')).toBeNull();
  });
  it('a valid local refund date without gateway confirmation is still sending', async () => {
    const w = cards();
    w.legs![0].refund!.airwallexRefundId = null;
    mount(Customer, { withdrawal: w });
    await flush();
    const sent = document.querySelector('[data-step=sent]');
    expect(sent?.getAttribute('data-state')).toBe('now');
    expect(sent?.textContent).toContain('Sending the refund');
    expect(sent?.querySelector('time')).toBeNull();
    expect(document.querySelector('[data-testid=sent-on]')).toBeNull();
  });

  it('B1: legacy reconcile stays available without a usable sent date', async () => {
    const w = cards();
    w.principal.flow = 'Legacy';
    w.principal.record.method = 'CardRefund';
    w.refunds = [{ ...w.legs![0].refund!, createdAt: 'invalid' }];
    w.legs = [];
    mount(Withdrawal, { withdrawal: w, admin: true });
    await flush();
    expect(document.querySelector('[data-testid="reconcile-now"]')).not.toBeNull();
  });
  it('B1: legacy reconcile stays reachable as the reminder ages past fifteen days without polling', async () => {
    const w = cards([15 * DAY - 5_000]);
    w.principal.flow = 'Legacy';
    w.principal.record.method = 'CardRefund';
    w.refunds = [w.legs![0].refund!];
    w.legs = [];
    mount(Withdrawal, { withdrawal: w, admin: true });
    await vi.advanceTimersByTimeAsync(3_000);
    await tick();
    expect(document.querySelector('[data-testid="reconcile-now"]')).not.toBeNull();
    await vi.advanceTimersByTimeAsync(4_000);
    await tick();
    expect(text()).toContain('Still not arrived? Check with Airwallex');
    expect(document.querySelector('[data-testid="reconcile-now"]')).not.toBeNull();
  });
  it.each([false, true])(
    'B2: needs-action keeps a healthy sibling refund calm with its own dates (admin=%s)',
    async admin => {
      const w = cards([3_600_000, 2 * DAY]);
      w.principal.status.status = 'RequireManualIntervention';
      w.principal.manualReason = 'card_refund_failed';
      if (admin) {
        w.principal.id += '-rmi-review';
        sessionStorage.setItem(`withdrawal-approval-unresolved:${w.principal.id}`, '1');
      }
      w.legs![1].status = 'Failed';
      w.legs![1].definitivelyFailed = true;
      w.legs![1].refund!.status = 'Failed';
      mount(admin ? Admin : Customer, { withdrawal: w, ...(admin ? { onRefreshLive: vi.fn() } : {}) });
      await flush();
      expect(document.querySelector('[data-testid="expected-by"] time')?.getAttribute('datetime')).toBe(
        new Date(NOW - 3_600_000 + 15 * DAY).toISOString(),
      );
      expect(text()).toContain('up to 15 days');
      expect(text()).not.toContain('Sending to the bank');
      expect(text()).not.toContain('Not moving?');
      expect(document.querySelector('.animate-spin')).toBeNull();
      expect(
        admin
          ? document.querySelector('[data-testid="pieces-rmi"]')
          : document.querySelector('[data-outcome="review"]'),
      ).not.toBeNull();
      expect(text()).toContain('Failed');
    },
  );
  it('B3: in-flight PayNow retains the beneficiary name and phone', async () => {
    mount(Customer, { withdrawal: payNow() });
    await flush();
    expect(text()).toContain('TAN AH KOW');
    expect(text()).toContain('+65 9123 4567');
  });
  it('B3: a pending card send retains the AIRWALLEX statement descriptor', async () => {
    const w = cards();
    w.legs![0].refund = null;
    mount(Customer, { withdrawal: w });
    await flush();
    expect(text()).toContain('AIRWALLEX');
  });
  it.each(['IN_APPROVAL', 'CREATED', 'PENDING', 'SCHEDULED', 'CANCELED', 'DECLINED', 'EXPIRED', 'SETTLED'])(
    'S1: %s never gets an arrival promise or a sent claim',
    async gateway => {
      mount(Customer, { withdrawal: payNow(gateway) });
      await vi.advanceTimersByTimeAsync(20 * 60_000);
      await tick();
      expect(text()).not.toContain('within a minute');
      expect(text()).not.toContain('PayNow sent.');
      expect(text()).not.toContain('Still not arrived?');
      if (gateway === 'IN_APPROVAL')
        expect(document.querySelector('[data-testid="status-title"]')?.textContent).toContain('Waiting for approval');
      if (['CREATED', 'PENDING', 'SCHEDULED'].includes(gateway))
        expect(document.querySelector('[data-testid="status-title"]')?.textContent).toContain('Preparing your PayNow');
    },
  );
  it('S1: legacy IN_APPROVAL retains its immediate gateway reconcile action', async () => {
    const w = payNow('IN_APPROVAL');
    w.principal.flow = 'Legacy';
    w.principal.record.method = 'PayNow';
    w.principal.payout = w.legs![0].payout;
    mount(PayoutStatus, { withdrawal: w.principal, admin: true });
    await flush();
    expect(document.querySelector('[data-testid="payout-refresh"]')).not.toBeNull();
  });
  it('S2: an overdue PayNow leg in a mixed withdrawal with card refund rows gets Contact us', async () => {
    const w = cards([3_600_000, 2 * DAY]);
    w.principal.source = null;
    w.principal.record.amount = 66;
    w.legs!.push(payNow().legs![0]);
    mount(Customer, { withdrawal: w });
    await vi.advanceTimersByTimeAsync(20 * 60_000);
    await tick();
    expect(document.querySelectorAll('[data-testid="status-refund"]')).toHaveLength(2);
    expect(
      document.querySelector('[data-testid="waiting-status"][data-rail="paynow"] [data-testid="waiting-prompt"]')
        ?.textContent,
    ).toContain('Contact us');
  });
  it('S3: overdue Pieces shows one Airwallex instruction and one Re-sync action', async () => {
    mount(Admin, { withdrawal: cards([16 * DAY]), onRefreshLive: vi.fn() });
    await flush();
    expect(text().match(/Still not arrived\? Check with Airwallex/g)).toHaveLength(1);
    expect(document.querySelectorAll('[data-testid="resync"]')).toHaveLength(1);
    expect(document.querySelector('[data-testid="approval-refresh"]')).toBeNull();
    expect(text()).not.toContain('Refresh now');
  });
});
