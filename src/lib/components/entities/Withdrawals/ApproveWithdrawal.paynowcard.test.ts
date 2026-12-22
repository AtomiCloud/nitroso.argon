// @vitest-environment jsdom
/**
 * Old-style PayNow Approve dialog: a red warning when part of the payout could have gone back to the customer's card(s),
 * a small grey "card check unavailable" when the read fails (old zinc), and Approve is NEVER blocked by either.
 */
import { describe, it, expect, beforeAll, beforeEach, afterEach, vi, type Mock } from 'vitest';
import { tick } from 'svelte';
import { waitLocale } from 'svelte-i18n';
import type { WithdrawalPrincipalRes } from '$lib/api/core/data-contracts';

const m = vi.hoisted(() => ({
  detail: null as unknown as Mock<unknown[], Promise<unknown>>,
  pool: null as unknown as Mock<unknown[], Promise<unknown>>,
  sources: null as unknown as Mock<unknown[], Promise<unknown>>,
  approve: null as unknown as Mock<unknown[], Promise<unknown>>,
}));

const ok = <T>(data: T) => Promise.resolve({ ok: true, status: 200, data } as unknown);
const fail = (status: number): Promise<unknown> => Promise.reject({ status, error: { detail: 'nope' } });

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
      vWithdrawalDetail2: (...a: unknown[]) => m.detail(...a),
      vWithdrawalRefundableDetail: (...a: unknown[]) => m.pool(...a),
      vWithdrawalSourcesDetail: (...a: unknown[]) => m.sources(...a),
      vWithdrawalApproveCreate: (...a: unknown[]) => m.approve(...a),
    }),
  };
});

const { default: ApproveWithdrawal } = await import('./ApproveWithdrawal.svelte');

let component: InstanceType<typeof ApproveWithdrawal> | null = null;
let seq = 0;

async function settle() {
  for (let i = 0; i < 10; i++) {
    await new Promise(r => setTimeout(r, 0));
    await tick();
  }
}

const payNow = (amount = 50): WithdrawalPrincipalRes =>
  ({
    id: `p-${++seq}`,
    createAt: '2026-12-18T00:00:00Z',
    status: { status: 'Pending' },
    record: { amount, method: 'PayNow', payNowNumber: '91234567' },
    payout: null,
    complete: null,
    payeeName: 'Tan Ah Kow',
  }) as unknown as WithdrawalPrincipalRes;

const owner = (usable: number, withdrawReserve: number) => ({
  principal: {},
  user: { id: 'user-1' },
  wallet: { id: 'w', usable, withdrawReserve, bookingReserve: 0 },
});
const card = (last4: string, available: number) => ({
  key: `card:${last4}`,
  kind: 'card',
  card: { brand: 'visa', last4 },
  available,
});

const buttons = () => [...document.querySelectorAll<HTMLButtonElement>('button')];
const approveButton = () => buttons().find(b => b.textContent?.trim() === 'Approve');
const q = (id: string) => document.querySelector(`[data-testid="${id}"]`);

async function open(w = payNow()) {
  component = new ApproveWithdrawal({ target: document.body, props: { withdrawal: w } });
  const trigger = buttons().find(b => b.textContent?.includes('Approve & pay now'));
  expect(trigger, 'trigger').toBeTruthy();
  trigger!.click();
  await settle();
}

beforeAll(async () => {
  await waitLocale('en');
});
beforeEach(() => {
  m.detail = vi.fn(() => ok(owner(0, 50)));
  m.pool = vi.fn(() => ok({ pool: 0, windowDays: 90 }));
  m.sources = vi.fn(() => ok({ sources: [] }));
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

describe('ApproveWithdrawal — PayNow card check', () => {
  it('warns in red with the amount and the cards, and Approve stays enabled', async () => {
    m.detail = vi.fn(() => ok(owner(0, 50)));
    m.pool = vi.fn(() => ok({ pool: 30, windowDays: 90 }));
    m.sources = vi.fn(() =>
      ok({ sources: [card('4242', 20), card('0001', 10), { key: 'paynow', kind: 'paynow', available: 20 }] }),
    );
    await open();
    const warn = q('approve-paynow-card-warning');
    expect(warn).toBeTruthy();
    expect(warn!.className).toContain('border-destructive');
    expect(warn!.textContent).toContain(
      "S$30.00 of this PayNow payout could be refunded to the customer's card(s) instead.",
    );
    expect(warn!.textContent).toContain('stolen-card cash-out pattern: check before approving.');
    expect(q('approve-paynow-card-list')!.textContent).toContain('4242');
    expect(q('approve-paynow-card-list')!.textContent).toContain('0001');
    expect(q('approve-paynow-card-numbers')!.textContent).toContain(
      'Card money (last 90 days): S$30.00 · other money: S$20.00',
    );
    expect(q('approve-paynow-card-check-unavailable')).toBeNull();
    expect(m.pool).toHaveBeenCalledWith('user-1', '1.0', expect.anything());
    expect(approveButton()!.disabled).toBe(false);
  });

  it('only the part above the non-card money is named', async () => {
    m.detail = vi.fn(() => ok(owner(20, 80)));
    m.pool = vi.fn(() => ok({ pool: 30, windowDays: 90 }));
    await open(payNow(80));
    expect(q('approve-paynow-card-warning')!.textContent).toContain('S$10.00 of this PayNow payout');
  });

  it('keeps the warning when the card list cannot be read', async () => {
    m.pool = vi.fn(() => ok({ pool: 50, windowDays: 90 }));
    m.sources = vi.fn(() => fail(400));
    await open();
    expect(q('approve-paynow-card-warning')).toBeTruthy();
    expect(q('approve-paynow-card-list')).toBeNull();
    expect(q('approve-paynow-card-check-unavailable')).toBeNull();
  });

  it('shows the warning at once while the card list is still loading', async () => {
    m.pool = vi.fn(() => ok({ pool: 50, windowDays: 90 }));
    m.sources = vi.fn(() => new Promise(() => {}));
    await open();
    expect(q('approve-paynow-card-warning')).toBeTruthy();
    expect(q('approve-paynow-card-check-loading')).toBeNull();
    expect(q('approve-paynow-card-list')).toBeNull();
  });

  it('a malformed card in the list does not hold the warning', async () => {
    m.pool = vi.fn(() => ok({ pool: 50, windowDays: 90 }));
    m.sources = vi.fn(() =>
      ok({
        sources: [{ key: 'a', kind: 'card', card: { brand: 42, last4: '4242' }, available: 20 }, card('0001', 10)],
      }),
    );
    await open();
    expect(q('approve-paynow-card-warning')).toBeTruthy();
    expect(q('approve-paynow-card-list')!.textContent).toContain('0001');
    expect(q('approve-paynow-card-list')!.textContent).not.toContain('4242');
  });

  it('no card money: no warning and no note', async () => {
    await open();
    expect(q('approve-paynow-card-warning')).toBeNull();
    expect(q('approve-paynow-card-check-unavailable')).toBeNull();
    expect(m.sources).not.toHaveBeenCalled();
    expect(approveButton()!.disabled).toBe(false);
  });

  it('a payout inside the non-card money does not warn even with a pool', async () => {
    m.detail = vi.fn(() => ok(owner(30, 70)));
    m.pool = vi.fn(() => ok({ pool: 30, windowDays: 90 }));
    await open(payNow(70));
    expect(q('approve-paynow-card-warning')).toBeNull();
  });

  it.each([
    ['old zinc without the route (404)', () => (m.pool = vi.fn(() => fail(404)))],
    ['a server error', () => (m.pool = vi.fn(() => fail(500)))],
    ['an answer that does not parse', () => (m.pool = vi.fn(() => ok({ nope: true })))],
    ['the withdrawal read failing', () => (m.detail = vi.fn(() => fail(500)))],
    ['a withdrawal read without the wallet', () => (m.detail = vi.fn(() => ok({ user: { id: 'u' } })))],
  ])('%s: no warning, a small grey note, Approve still works', async (_name, arrange) => {
    arrange();
    await open();
    expect(q('approve-paynow-card-warning')).toBeNull();
    const note = q('approve-paynow-card-check-unavailable');
    expect(note?.textContent).toContain('Card check unavailable');
    expect(note!.className).toContain('text-muted-foreground');
    expect(approveButton()!.disabled).toBe(false);
    approveButton()!.click();
    await settle();
    expect(m.approve).toHaveBeenCalled();
  });

  it('never reads it for an old-style card refund', async () => {
    const w = payNow();
    (w.record as { method: string }).method = 'CardRefund';
    component = new ApproveWithdrawal({ target: document.body, props: { withdrawal: w } });
    await settle();
    expect(m.pool).not.toHaveBeenCalled();
  });
});
