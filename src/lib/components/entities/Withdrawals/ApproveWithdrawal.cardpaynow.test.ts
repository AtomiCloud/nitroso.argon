// @vitest-environment jsdom
/**
 * Old-style back-to-card Approve dialog: a planned refund that zinc says is not a card payment (a PayNow top-up) shows in
 * red and Approve stays disabled; all-card plans and an older zinc (no `source` field) behave as before. The totals line
 * reads "Total to customer (after fee)", not "Sent now": card refunds take days.
 */
import { describe, it, expect, beforeAll, beforeEach, afterEach, vi, type Mock } from 'vitest';
import { tick } from 'svelte';
import { waitLocale } from 'svelte-i18n';
import type { WithdrawalPrincipalRes } from '$lib/api/core/data-contracts';

const m = vi.hoisted(() => ({
  preview: null as unknown as Mock<unknown[], Promise<unknown>>,
  approve: null as unknown as Mock<unknown[], Promise<unknown>>,
}));

const ok = <T>(data: T) => Promise.resolve({ ok: true, status: 200, data } as unknown);

vi.mock('$app/stores', async () => {
  const { readable } = await import('svelte/store');
  return { page: readable({ data: { locale: 'en' } }) };
});
vi.mock('$app/navigation', () => ({ invalidateAll: vi.fn(() => Promise.resolve()) }));
vi.mock('svelte-sonner', () => ({ toast: { info: vi.fn(), error: vi.fn() } }));
vi.mock('../../../../store', async () => {
  const { readable } = await import('svelte/store');
  return {
    api: readable({
      vFeeDetail: () => ok({ percentage: 0, flatAmount: 0, cap: null }),
      vAdminWithdrawalCardRefundPreview: (...a: unknown[]) => m.preview(...a),
      vWithdrawalApproveCreate: (...a: unknown[]) => m.approve(...a),
      vWithdrawalDetail2: () => Promise.resolve({ ok: false }),
    }),
  };
});

const { default: ApproveWithdrawal } = await import('./ApproveWithdrawal.svelte');

let component: InstanceType<typeof ApproveWithdrawal> | null = null;
let seq = 0;

async function settle() {
  for (let i = 0; i < 8; i++) {
    await new Promise(r => setTimeout(r, 0));
    await tick();
  }
}

const cardWithdrawal = (): WithdrawalPrincipalRes =>
  ({
    id: `c-${++seq}`,
    createAt: '2026-12-18T00:00:00Z',
    status: { status: 'Pending' },
    record: { amount: 40, method: 'CardRefund' },
    payout: null,
    complete: null,
  }) as unknown as WithdrawalPrincipalRes;

const frag = (over: Record<string, unknown> = {}) => ({
  paymentId: `00000000-0000-4000-8000-00000000000${++seq % 10}`,
  paymentRef: 'A94ABB2A',
  topUpAt: '2026-12-10T06:05:28Z',
  amount: 20,
  card: { brand: 'visa', last4: '4242' },
  via: null as string | null,
  ...over,
});
const plan = (fragments: unknown[]) => ({
  withdrawalId: '3bf0cb19-70a2-459c-a98e-ac442f8e0521',
  gross: 40,
  fee: 1,
  net: 39,
  fragments,
});

const buttons = () => [...document.querySelectorAll<HTMLButtonElement>('button')];
const approveButton = () => buttons().find(b => b.textContent?.trim() === 'Approve');
const text = () => document.body.textContent ?? '';

async function open(fragments: unknown[]) {
  m.preview = vi.fn(() => ok(plan(fragments)));
  component = new ApproveWithdrawal({ target: document.body, props: { withdrawal: cardWithdrawal() } });
  const trigger = buttons().find(b => b.textContent?.includes('Auto approve (Airwallex)'));
  expect(trigger, 'trigger').toBeTruthy();
  trigger!.click();
  await settle();
}

beforeAll(async () => {
  await waitLocale('en');
});
beforeEach(() => {
  m.approve = vi.fn(() => ok({}));
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
  component?.$destroy();
  component = null;
  document.body.innerHTML = '';
  sessionStorage.clear();
  vi.restoreAllMocks();
});

describe('ApproveWithdrawal — old-style card refund onto a PayNow top-up', () => {
  it('marks the PayNow refund red, says what to do, and keeps Approve disabled', async () => {
    await open([frag({ source: 'card' }), frag({ source: 'pay_now', card: null })]);
    const rows = [...document.querySelectorAll('[data-testid="approve-card-fragment"]')];
    expect(rows).toHaveLength(2);
    expect(rows[0].querySelector('[data-testid="approve-card-fragment-not-card"]')).toBeNull();
    const red = rows[1].querySelector('[data-testid="approve-card-fragment-not-card"]');
    expect(red?.textContent).toContain('This top-up was PayNow: it cannot be refunded to a card');
    expect(rows[1].className).toContain('border-destructive');
    expect(document.querySelector('[data-testid="approve-card-paynow-blocked"]')?.textContent).toContain(
      'Use "Remake as new withdrawal" or PayNow instead',
    );
    expect(approveButton()!.disabled).toBe(true);
    approveButton()!.click();
    await settle();
    expect(m.approve).not.toHaveBeenCalled();
  });

  it('an all-card plan (googlepay and applepay arrive as card) approves as before', async () => {
    await open([frag({ source: 'card' }), frag({ source: 'card', via: 'applepay' })]);
    expect(document.querySelector('[data-testid="approve-card-fragment-not-card"]')).toBeNull();
    expect(document.querySelector('[data-testid="approve-card-paynow-blocked"]')).toBeNull();
    expect(approveButton()!.disabled).toBe(false);
  });

  it("an older zinc that sends no source keeps today's behaviour", async () => {
    await open([frag(), frag()]);
    expect(document.querySelector('[data-testid="approve-card-fragment-not-card"]')).toBeNull();
    expect(approveButton()!.disabled).toBe(false);
  });

  it('labels the total "Total to customer (after fee)"', async () => {
    await open([frag({ source: 'card' })]);
    expect(text()).toContain('Total to customer (after fee)');
    expect(text()).not.toContain('Sent now');
  });

  it('keeps Approve disabled until zinc has answered, then follows the answer', async () => {
    let answer: (v: unknown) => void = () => {};
    m.preview = vi.fn(() => new Promise(res => (answer = res)));
    component = new ApproveWithdrawal({ target: document.body, props: { withdrawal: cardWithdrawal() } });
    buttons()
      .find(b => b.textContent?.includes('Auto approve (Airwallex)'))!
      .click();
    await settle();
    expect(approveButton()!.disabled).toBe(true);
    answer({ ok: true, status: 200, data: plan([frag({ source: 'card' })]) });
    await settle();
    expect(approveButton()!.disabled).toBe(false);
  });

  it("a failed preview (older zinc: no route) falls back to today's behaviour", async () => {
    m.preview = vi.fn(() => Promise.reject({ status: 404, error: {} }));
    component = new ApproveWithdrawal({ target: document.body, props: { withdrawal: cardWithdrawal() } });
    buttons()
      .find(b => b.textContent?.includes('Auto approve (Airwallex)'))!
      .click();
    await settle();
    expect(approveButton()!.disabled).toBe(false);
  });
});
