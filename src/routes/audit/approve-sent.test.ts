// @vitest-environment jsdom
/**
 * "Where the money went" on an old-style approve in the audit trail (one PayNow payout, or a legacy card withdrawal):
 * its one money line keeps a " · " between the amount, the fee and what was sent. A bare " · " that opens an {#if}
 * loses its first space in the client build, and the line read "Amount S$10.00· Fee −S$1.50 · Sent S$8.50".
 */
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { tick } from 'svelte';
import { waitLocale } from 'svelte-i18n';
import type { WithdrawalRes } from '$lib/api/core/data-contracts';
import { WID, WITHDRAWALS } from '$lib/api/pieces-mock/fixtures';
import { formatMoney } from '$lib/i18n';
import { LOOKUP_TTL_MS, clearWithdrawalLookups } from './withdrawal-lookup';

const m = vi.hoisted(() => ({ answer: null as unknown, detail: null as unknown as (...a: unknown[]) => unknown }));

// the client lifecycle: the block reads its withdrawal in onMount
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
vi.mock('$app/environment', () => ({ browser: true }));
vi.mock('../../store', async () => {
  const { readable } = await import('svelte/store');
  return {
    api: readable({
      vWithdrawalDetail2: (...a: unknown[]) => {
        m.detail(...a);
        return Promise.resolve({ ok: true, status: 200, data: m.answer });
      },
    }),
  };
});
vi.mock('svelte-sonner', () => ({ toast: { info: vi.fn(), error: vi.fn() } }));

const { default: ApproveSent } = await import('./ApproveSent.svelte');
type Comp = { $destroy(): void };
const mounted: Comp[] = [];
/** the words a person reads in an element (the hidden sizing copy of an EventTime is left out) */
const readText = (el: Element): string => {
  const copy = el.cloneNode(true) as Element;
  copy.querySelectorAll('.reservation').forEach(r => r.remove());
  return (copy.textContent ?? '').replace(/\s+/g, ' ').trim();
};
/** an old-style withdrawal with its own id (each id is read once and the answer is reused for 30 s) */
const legacy = (id: string, method: 'PayNow' | 'CardRefund'): WithdrawalRes => {
  const w = structuredClone(WITHDRAWALS[WID.legacy]()) as unknown as WithdrawalRes;
  w.principal.id = id;
  w.principal.record = { amount: 10, method, payNowNumber: method === 'PayNow' ? '91234567' : null } as never;
  return w;
};
async function mount(withdrawal: WithdrawalRes, fee: number | null): Promise<string[]> {
  m.answer = withdrawal;
  const target = document.createElement('div');
  const c = new (ApproveSent as unknown as new (o: { target: Element; props: unknown }) => Comp)({
    target,
    props: { event: { id: 'ev-1', withdrawalId: withdrawal.principal.id, fee, details: {} } },
  });
  mounted.push(c);
  for (let i = 0; i < 8; i++) {
    await new Promise(resolve => setTimeout(resolve, 0));
    await tick();
  }
  const block = target.querySelector('[data-testid="approve-sent"]');
  expect(block, 'the block is on screen').not.toBeNull();
  return [...block!.querySelectorAll('span.tabular-nums')].map(readText);
}

beforeAll(async () => {
  await waitLocale('en');
});
beforeEach(() => {
  clearWithdrawalLookups();
  m.detail = vi.fn();
});
afterEach(() => {
  while (mounted.length) mounted.pop()!.$destroy();
  document.body.innerHTML = '';
});

describe('the money line of an old-style approve (client build)', () => {
  it('PayNow: amount · fee · sent, each separated by " · "', async () => {
    expect(await mount(legacy('c0ffee00-0000-4000-8000-000000000001', 'PayNow'), 1.5)).toEqual([
      'Amount S$10.00 · Fee −S$1.50 · Sent S$8.50',
    ]);
    expect(m.detail).toHaveBeenCalledWith('c0ffee00-0000-4000-8000-000000000001', '1.0', undefined, {
      cache: 'no-store',
    });
  });
  it('a legacy card withdrawal: the same line', async () => {
    expect(await mount(legacy('c0ffee00-0000-4000-8000-000000000002', 'CardRefund'), 0.25)).toEqual([
      'Amount S$10.00 · Fee −S$0.25 · Sent S$9.75',
    ]);
  });
  it('without a fee the line is only the amount', async () => {
    expect(await mount(legacy('c0ffee00-0000-4000-8000-000000000003', 'PayNow'), null)).toEqual(['Amount S$10.00']);
  });
  it('one withdrawal is read once, while the answer is reused', async () => {
    const w = legacy('c0ffee00-0000-4000-8000-000000000004', 'PayNow');
    await mount(w, 1);
    await mount(w, 1);
    expect(m.detail).toHaveBeenCalledTimes(1);
    expect(LOOKUP_TTL_MS).toBe(30_000);
  });
  it('the amounts are money text', () => {
    expect([formatMoney(10, 'en'), formatMoney(1.5, 'en'), formatMoney(8.5, 'en')]).toEqual([
      'S$10.00',
      'S$1.50',
      'S$8.50',
    ]);
  });
});
