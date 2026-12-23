// @vitest-environment jsdom
/**
 * Round 4 (strict owner rule): every screen that pays CARD money out as cash is for owners, with the red warning, the tick and
 * a typed reason: switch to PayNow (reason), mark paid of a card-funded PayNow part, and the old Complete of a back-to-card
 * withdrawal. A plain admin sees the control disabled (or no form) and the owner-only note.
 */
import { afterEach, beforeAll, describe, expect, it, vi, type Mock } from 'vitest';
import { tick } from 'svelte';
import { waitLocale } from 'svelte-i18n';
import type { WithdrawalPrincipalRes, WithdrawalRes } from '$lib/api/core/data-contracts';
import { WID, WITHDRAWALS } from '$lib/api/pieces-mock/fixtures';

/* eslint-disable @typescript-eslint/no-explicit-any */
const m = vi.hoisted(() => ({
  switchTo: null as unknown as Mock<any[], any>,
  markPaid: null as unknown as Mock<any[], any>,
  complete: null as unknown as Mock<any[], any>,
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
  return { page: readable({ data: { locale: 'en' } }), navigating: readable(null), updated: readable(false) };
});
vi.mock('$app/navigation', () => ({ invalidateAll: vi.fn(() => Promise.resolve()) }));
vi.mock('svelte-sonner', () => ({ toast: { info: vi.fn(), error: vi.fn() } }));
vi.mock('../../../../../store', async () => {
  const { readable } = await import('svelte/store');
  return {
    api: readable({
      vWithdrawalLegSwitchToPaynowCreate: (...a: unknown[]) => m.switchTo(...a),
      vWithdrawalLegMarkPaidCreate: (...a: unknown[]) => m.markPaid(...a),
      vWithdrawalCompleteCreate: (...a: unknown[]) => m.complete(...a),
      vWithdrawalDetail2: (...a: unknown[]) => m.detail(...a),
    }),
  };
});

const { default: LegActions } = await import('./LegActions.svelte');
const { default: CompleteWithdrawalManual } = await import('../CompleteWithdrawalManual.svelte');
type Comp = { $destroy(): void };
const mounted: Comp[] = [];
const mount = (C: unknown, props: Record<string, unknown>) => {
  const c = new (C as new (o: { target: Element; props: unknown }) => Comp)({ target: document.body, props });
  mounted.push(c);
  return c;
};
async function settle() {
  for (let i = 0; i < 6; i++) {
    await new Promise(r => setTimeout(r, 0));
    await tick();
  }
}
const q = (id: string) => document.querySelector<HTMLElement>(`[data-testid="${id}"]`);
const type = (id: string, value: string) => {
  const el = q(id) as HTMLTextAreaElement;
  el.value = value;
  el.dispatchEvent(new Event('input', { bubbles: true }));
};
const file = () => {
  const input = document.querySelector<HTMLInputElement>('input[type="file"]')!;
  Object.defineProperty(input, 'files', {
    value: [new File(['x'], 'r.png', { type: 'image/png' })],
    configurable: true,
  });
  input.dispatchEvent(new Event('change', { bubbles: true }));
};

beforeAll(async () => {
  await waitLocale('en');
});
afterEach(() => {
  while (mounted.length) mounted.pop()!.$destroy();
  document.body.innerHTML = '';
  sessionStorage.clear();
});

const failedCard = (): WithdrawalRes => {
  const w = WITHDRAWALS[WID.cardFailed]();
  return w;
};

describe('switch to PayNow turns card money into cash: owner only, with a reason', () => {
  it('a plain admin sees it disabled with the owner-only note', async () => {
    const w = failedCard();
    mount(LegActions, { withdrawal: w, leg: w.legs!.find(l => l.rail === 'Card')!, viewerIsOwner: false });
    await settle();
    expect((q('switch-trigger') as HTMLButtonElement).disabled).toBe(true);
    expect(q('switch-owner-only')).not.toBeNull();
  });
  it('an owner must type a reason; it is sent as the note', async () => {
    const w = failedCard();
    const card = w.legs!.find(l => l.rail === 'Card')!;
    m.switchTo = vi.fn(() => Promise.resolve({ data: w, status: 200 }));
    m.detail = vi.fn(() => Promise.resolve({ ok: true, data: w }));
    mount(LegActions, { withdrawal: w, leg: card, viewerIsOwner: true });
    await settle();
    q('switch-trigger')!.click();
    await settle();
    const submit = q('switch-submit') as HTMLButtonElement;
    expect(submit.disabled).toBe(true);
    type('switch-note', 'short');
    await settle();
    expect(submit.disabled).toBe(true);
    type('switch-note', '  the customer card is closed  ');
    await settle();
    expect(submit.disabled).toBe(false);
    submit.click();
    await settle();
    expect(m.switchTo).toHaveBeenCalledTimes(1);
    expect(m.switchTo.mock.calls[0].slice(0, 4)).toEqual([
      w.principal.id,
      card.id,
      '1.0',
      { note: 'the customer card is closed' },
    ]);
  });
});

describe('mark paid of a PayNow part funded by card money is a cash-out too', () => {
  const failedPayNowOnCard = (): { w: WithdrawalRes; id: string } => {
    const w = WITHDRAWALS[WID.failover]();
    const pn = w.legs!.find(l => l.rail === 'PayNow')!;
    Object.assign(pn, {
      status: 'Failed',
      definitivelyFailed: true,
      slices: [{ lotId: 'l1', amount: pn.gross, source: 'Card', pieceCreatedAt: '2026-11-01T00:00:00Z' }],
    });
    return { w, id: pn.id };
  };
  it('a plain admin: disabled with the owner-only note', async () => {
    const { w, id } = failedPayNowOnCard();
    mount(LegActions, { withdrawal: w, leg: w.legs!.find(l => l.id === id)!, viewerIsOwner: false });
    await settle();
    expect((q('markpaid-trigger') as HTMLButtonElement).disabled).toBe(true);
    expect(q('markpaid-owner-only')).not.toBeNull();
  });
  it('an owner gets the red warning, the tick and the reason, and they are sent', async () => {
    const { w, id } = failedPayNowOnCard();
    m.markPaid = vi.fn(() => Promise.resolve({ data: w, status: 200 }));
    m.detail = vi.fn(() => Promise.resolve({ ok: true, data: w }));
    mount(LegActions, { withdrawal: w, leg: w.legs!.find(l => l.id === id)!, viewerIsOwner: true });
    await settle();
    q('markpaid-trigger')!.click();
    await settle();
    expect(q('markpaid-cashout-warning')).not.toBeNull();
    file();
    type('markpaid-note', 'the payee confirmed it by phone');
    (q('markpaid-ack') as HTMLInputElement).click();
    await settle();
    const submit = q('markpaid-submit') as HTMLButtonElement;
    expect(submit.disabled).toBe(false);
    submit.click();
    await settle();
    expect(m.markPaid.mock.calls[0][3]).toMatchObject({
      paidVia: 'paynow',
      acknowledgeCardCashOut: true,
      note: 'the payee confirmed it by phone',
    });
  });
});

describe('the old Complete of a back-to-card withdrawal holds card money', () => {
  const legacyCard = (): WithdrawalPrincipalRes =>
    ({
      id: 'c0ffee00-0000-4000-8000-000000000001',
      createAt: '2026-12-18T03:13:10Z',
      status: { status: 'Pending' },
      record: { amount: 100, method: 'CardRefund', payNowNumber: null },
      complete: null,
      payout: { fee: 2.5 },
      flow: 'Legacy',
    }) as unknown as WithdrawalPrincipalRes;
  const open = async (owner: boolean) => {
    mount(CompleteWithdrawalManual, { withdrawal: legacyCard(), viewerIsOwner: owner });
    await settle();
    (document.querySelector('[data-dialog-trigger], button') as HTMLButtonElement).click();
    await settle();
  };
  it('a plain admin gets no form, only the owner-only note, and cannot submit', async () => {
    await open(false);
    expect(q('complete-owner-only')).not.toBeNull();
    expect(q('complete-ack')).toBeNull();
    file();
    await settle();
    expect((q('complete-submit') as HTMLButtonElement).disabled).toBe(true);
  });
  it('an owner needs the tick and a reason, then they are sent with the receipt', async () => {
    m.complete = vi.fn(() => Promise.resolve({ data: {}, status: 200 }));
    await open(true);
    expect(q('complete-cashout-warning')).not.toBeNull();
    file();
    await settle();
    const submit = q('complete-submit') as HTMLButtonElement;
    expect(submit.disabled).toBe(true);
    (q('complete-ack') as HTMLInputElement).click();
    type('complete-note', 'the card was closed by the bank');
    await settle();
    expect(submit.disabled).toBe(false);
    submit.click();
    await settle();
    expect(m.complete.mock.calls[0][2]).toMatchObject({
      note: 'the card was closed by the bank',
      acknowledgeCardCashOut: true,
    });
  });
});
