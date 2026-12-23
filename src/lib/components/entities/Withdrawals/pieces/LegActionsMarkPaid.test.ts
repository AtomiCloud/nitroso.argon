// @vitest-environment jsdom
/**
 * Mark paid of a CARD part is card money paid out as cash: owner only, with the red warning, the tick and a typed
 * reason (zinc enforces the same). A part held for a hand payment is never marked paid the old way.
 */
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi, type Mock } from 'vitest';
import { tick } from 'svelte';
import { waitLocale } from 'svelte-i18n';
import type { WithdrawalRes } from '$lib/api/core/data-contracts';
import { WID, WITHDRAWALS } from '$lib/api/pieces-mock/fixtures';

/* eslint-disable @typescript-eslint/no-explicit-any */
const m = vi.hoisted(() => ({ mark: null as unknown as Mock<any[], any> }));

vi.mock('svelte', async () => {
  const actual = await vi.importActual<typeof import('svelte')>('svelte');
  // @ts-expect-error svelte/internal ships no type declarations
  const client = (await import('svelte/internal')) as unknown as typeof import('svelte');
  return { ...actual, onMount: client.onMount, onDestroy: client.onDestroy };
});
vi.mock('$app/stores', async () => {
  const { readable } = await import('svelte/store');
  return {
    page: readable({ data: { locale: 'en', session: { roles: ['admin'] } } }),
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
      vWithdrawalLegMarkPaidCreate: (...a: unknown[]) => m.mark(...a),
      vWithdrawalDetail2: vi.fn(() => Promise.resolve({ ok: false })),
    }),
  };
});

const { default: LegActions } = await import('./LegActions.svelte');
type Comp = { $destroy(): void };
const mounted: Comp[] = [];
const mount = (props: Record<string, unknown>) => {
  const c = new (LegActions as unknown as new (o: { target: Element; props: unknown }) => Comp)({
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
const failedCard = (): WithdrawalRes => WITHDRAWALS[WID.cardFailed]();

beforeAll(async () => {
  await waitLocale('en');
});
beforeEach(() => {
  m.mark = vi.fn().mockResolvedValue({ data: {}, status: 200 });
});
afterEach(() => {
  while (mounted.length) mounted.pop()!.$destroy();
  document.body.innerHTML = '';
});

describe('Mark paid of a card part', () => {
  it('a plain admin cannot: the button is disabled and says only an owner can', async () => {
    const w = failedCard();
    mount({ withdrawal: w, leg: w.legs![0], viewerIsOwner: false });
    await flush();
    expect((q('markpaid-trigger') as HTMLButtonElement).disabled).toBe(true);
    expect(q('markpaid-owner-only')!.textContent).toMatch(/owners only/);
  });
  it('an owner sees the red warning, the tick and the reason; the button needs all three and the file', async () => {
    const w = failedCard();
    mount({ withdrawal: w, leg: w.legs![0], viewerIsOwner: true });
    await flush();
    expect((q('markpaid-trigger') as HTMLButtonElement).disabled).toBe(false);
    q('markpaid-trigger')!.click();
    await flush();
    expect(q('markpaid-cashout-warning')).not.toBeNull();
    const submit = [...document.querySelectorAll<HTMLButtonElement>('[role=dialog] button')].find(b =>
      /Mark paid|Mark as paid/i.test(b.textContent ?? ''),
    );
    expect(submit, 'submit button').toBeTruthy();
    expect(submit!.disabled).toBe(true);
    (q('markpaid-ack') as HTMLInputElement).click();
    const note = q('markpaid-note') as HTMLTextAreaElement;
    note.value = 'customer card is closed';
    note.dispatchEvent(new Event('input', { bubbles: true }));
    await flush();
    // still no receipt file
    expect(submit!.disabled).toBe(true);
  });
  it('a held part has no Mark paid at all (it is paid through Pay by hand, or released first)', async () => {
    const w = failedCard();
    Object.assign(w.legs![0], { handHeld: true, handHeldBy: 'a', handHeldAt: '2026-12-22T01:00:00Z' });
    mount({ withdrawal: w, leg: w.legs![0], viewerIsOwner: true });
    await flush();
    expect(q('markpaid-trigger')).toBeNull();
  });
});
