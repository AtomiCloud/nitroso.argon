// @vitest-environment jsdom
/**
 * The Pay-by-hand button and dialog: always on screen for a Pending withdrawal (disabled with the reason when it cannot
 * be used), one form per part, owner-only card cash-out, one submit per part, and the withdrawal read again afterwards.
 */
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi, type Mock } from 'vitest';
import { tick } from 'svelte';
import { waitLocale } from 'svelte-i18n';
import type { WithdrawalRes } from '$lib/api/core/data-contracts';
import { WID, WITHDRAWALS } from '$lib/api/pieces-mock/fixtures';

/* eslint-disable @typescript-eslint/no-explicit-any */
const m = vi.hoisted(() => ({
  roles: ['admin'] as string[],
  pay: null as unknown as Mock<any[], any>,
  detail: null as unknown as Mock<any[], any>,
}));

vi.mock('svelte', async () => {
  const actual = await vi.importActual<typeof import('svelte')>('svelte');
  // @ts-expect-error svelte/internal ships no type declarations
  const client = (await import('svelte/internal')) as unknown as typeof import('svelte');
  return { ...actual, onMount: client.onMount, onDestroy: client.onDestroy };
});
vi.mock('$app/stores', async () => {
  const { readable } = await import('svelte/store');
  return {
    page: {
      subscribe: (run: (v: unknown) => void) =>
        readable({ data: { locale: 'en', session: { roles: m.roles } } }).subscribe(run),
    },
    navigating: readable(null),
    updated: readable(false),
  };
});
vi.mock('$app/navigation', () => ({ invalidateAll: vi.fn(() => Promise.resolve()) }));
vi.mock('svelte-sonner', () => ({ toast: { info: vi.fn(), error: vi.fn() } }));
vi.mock('../../../../../store', async () => {
  const { readable } = await import('svelte/store');
  return {
    api: readable({
      vWithdrawalLegPayByHandCreate: (...a: unknown[]) => m.pay(...a),
      vWithdrawalDetail2: (...a: unknown[]) => m.detail(...a),
    }),
  };
});

const { default: PayByHandDialog } = await import('./PayByHandDialog.svelte');
type Comp = { $destroy(): void };
const mounted: Comp[] = [];
const mount = (props: Record<string, unknown>) => {
  const c = new (PayByHandDialog as unknown as new (o: { target: Element; props: unknown }) => Comp)({
    target: document.body,
    props,
  });
  mounted.push(c);
  return c;
};
const q = (id: string) => document.querySelector<HTMLElement>(`[data-testid="${id}"]`);
const flush = async () => {
  await new Promise(r => setTimeout(r, 0));
  await tick();
};
const open = async () => {
  q('pay-by-hand-trigger')!.click();
  await flush();
};
const pending = (): WithdrawalRes => WITHDRAWALS[WID.mixed]();
const noProblem = (r: unknown) => r;

beforeAll(async () => {
  await waitLocale('en');
});
beforeEach(() => {
  m.roles = ['admin'];
  m.pay = vi.fn().mockResolvedValue({ data: {}, status: 200 });
  m.detail = vi.fn().mockResolvedValue({ ok: true, data: WITHDRAWALS[WID.mixed]() });
});
afterEach(() => {
  while (mounted.length) mounted.pop()!.$destroy();
  document.body.innerHTML = '';
  noProblem(0);
});

describe('the button', () => {
  it('is on a Pending withdrawal, enabled', async () => {
    mount({ withdrawal: pending() });
    await flush();
    const b = q('pay-by-hand-trigger') as HTMLButtonElement;
    expect(b.textContent).toContain('Pay by hand instead (upload receipt)');
    expect(b.disabled).toBe(false);
  });
  it('stays on screen but disabled, with the reason in plain words, once Approve started', async () => {
    const w = pending();
    // every part is Approve-touched and not stuck: Approve took the card part and failed the other without proof
    w.legs![0].status = 'Processing';
    w.legs![0].refund = { createdAt: new Date().toISOString() } as never;
    w.legs![1].status = 'Failed';
    w.legs![1].definitivelyFailed = false;
    mount({ withdrawal: w });
    await flush();
    const b = q('pay-by-hand-trigger') as HTMLButtonElement;
    expect(b.disabled).toBe(true);
    expect(q('pay-by-hand-why')!.textContent).toMatch(/Airwallex has not confirmed/);
  });
  it('is not drawn on a finished withdrawal', async () => {
    mount({ withdrawal: WITHDRAWALS[WID.completed]() });
    await flush();
    expect(q('pay-by-hand-trigger')).toBeNull();
  });
});

describe('the dialog', () => {
  it('lists each part with its amount and where to pay; a card part offers only the same-card refund to an admin', async () => {
    mount({ withdrawal: pending() });
    await flush();
    await open();
    expect(q('pay-by-hand-progress')!.textContent).toContain('0 of 2');
    const parts = [...document.querySelectorAll('[data-testid^="pbh-part-"]')];
    expect(parts).toHaveLength(2);
    const card = parts.find(p => p.textContent?.includes('Card refund'))!;
    expect(card.textContent).toContain('Refund it to the same card');
    expect(card.querySelector('[data-testid="pbh-via-cashout-paynow"]')).toBeNull();
    expect(card.querySelector('[data-testid="pbh-owner-note"]')).not.toBeNull();
    const payNow = parts.find(p => !p.textContent?.includes('Card refund'))!;
    expect(payNow.querySelector('[data-testid="pbh-where"]')!.textContent).toMatch(/Pay .+ · \+65/);
  });
  it('the owner may pick card cash-out: the red warning and the tick appear only then', async () => {
    m.roles = ['owner'];
    mount({ withdrawal: pending() });
    await flush();
    await open();
    expect(q('pbh-cashout-warning')).toBeNull();
    q('pbh-via-cashout-paynow')!.click();
    await flush();
    expect(q('pbh-cashout-warning')).not.toBeNull();
    expect(q('pbh-ack')).not.toBeNull();
  });
  it('sends one part with its receipt and refund id, then reads the withdrawal again', async () => {
    const updated = vi.fn();
    const c = mount({ withdrawal: pending() });
    (c as any).$on('updated', updated);
    await flush();
    await open();
    const cardPart = [...document.querySelectorAll('[data-testid^="pbh-part-"]')].find(p =>
      p.textContent?.includes('Card refund'),
    )!;
    const id = cardPart.getAttribute('data-testid')!.replace('pbh-part-', '');
    const file = new File(['x'], 'r.png', { type: 'image/png' });
    const input = cardPart.querySelector<HTMLInputElement>('[data-testid="pbh-file"]')!;
    Object.defineProperty(input, 'files', { value: [file], configurable: true });
    input.dispatchEvent(new Event('change', { bubbles: true }));
    const refund = cardPart.querySelector<HTMLInputElement>('[data-testid="pbh-refund-id"]')!;
    refund.value = ' rfd_123 ';
    refund.dispatchEvent(new Event('input', { bubbles: true }));
    await flush();
    q(`pbh-submit-${id}`)!.click();
    await flush();
    await flush();
    expect(m.pay).toHaveBeenCalledTimes(1);
    const [wid, legId, version, body] = m.pay.mock.calls[0];
    expect([wid, legId, version]).toEqual([WID.mixed, id, '1.0']);
    expect(body).toMatchObject({
      paidVia: 'card_manual_refund',
      refundId: 'rfd_123',
      acknowledgeCardCashOut: false,
      file,
    });
    expect(m.detail).toHaveBeenCalled();
    expect(updated).toHaveBeenCalled();
  });
  it('does not send a part whose form is incomplete, and says what is missing', async () => {
    mount({ withdrawal: pending() });
    await flush();
    await open();
    const part = document.querySelector('[data-testid^="pbh-part-"]')!;
    const id = part.getAttribute('data-testid')!.replace('pbh-part-', '');
    q(`pbh-submit-${id}`)!.click();
    await flush();
    expect(m.pay).not.toHaveBeenCalled();
    expect(part.querySelector('[data-testid="pbh-errors"]')!.textContent).toMatch(/receipt/i);
  });
  it('shows the refusal in plain words and still reads the withdrawal again', async () => {
    m.pay = vi.fn().mockRejectedValue({
      status: 409,
      error: { type: 'https://x/problems/leg_not_pending', title: 'x' },
    });
    mount({ withdrawal: pending() });
    await flush();
    await open();
    const part = document.querySelector('[data-testid^="pbh-part-"]')!;
    const id = part.getAttribute('data-testid')!.replace('pbh-part-', '');
    const file = new File(['x'], 'r.png', { type: 'image/png' });
    const input = part.querySelector<HTMLInputElement>('[data-testid="pbh-file"]')!;
    Object.defineProperty(input, 'files', { value: [file], configurable: true });
    input.dispatchEvent(new Event('change', { bubbles: true }));
    const refund = part.querySelector<HTMLInputElement>('[data-testid="pbh-refund-id"]');
    if (refund) {
      refund.value = 'rfd_1';
      refund.dispatchEvent(new Event('input', { bubbles: true }));
    }
    await flush();
    q(`pbh-submit-${id}`)!.click();
    await flush();
    await flush();
    expect(part.querySelector('[data-testid="pbh-problem"]')!.textContent).toMatch(/no longer waiting/);
    expect(m.detail).toHaveBeenCalled();
  });
});
