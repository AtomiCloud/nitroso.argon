// @vitest-environment jsdom
/**
 * The customer page of a withdrawal the team paid by hand: the uploaded receipt is drawn as a picture; if the browser
 * cannot draw it (a PDF), it is an "Open the receipt" link instead of a broken image.
 */
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { tick } from 'svelte';
import { waitLocale } from 'svelte-i18n';
import { WID, WITHDRAWALS } from '$lib/api/pieces-mock/fixtures';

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

const { default: CustomerWithdrawalStatus } = await import('./CustomerWithdrawalStatus.svelte');

type Comp = { $destroy(): void };
const mounted: Comp[] = [];

beforeAll(async () => {
  await waitLocale('en');
});
afterEach(() => {
  while (mounted.length) mounted.pop()!.$destroy();
  document.body.innerHTML = '';
});

const paidByHand = () => {
  const w = WITHDRAWALS[WID.singlePayNow]();
  w.principal.status = { status: 'Completed' } as never;
  const leg = w.legs![0];
  leg.status = 'Completed';
  leg.handPaidVia = 'bank';
  leg.completedAt = '2026-12-22T03:00:00Z';
  leg.receipt = { key: 'receipts/x', url: 'https://receipts.test/receipt-1' };
  return w;
};

describe('a part the team paid by hand, on the customer page', () => {
  it('draws the uploaded receipt as a picture', async () => {
    const c = new (CustomerWithdrawalStatus as unknown as new (o: { target: Element; props: unknown }) => Comp)({
      target: document.body,
      props: { withdrawal: paidByHand(), currentUserId: null, stalled: false },
    });
    mounted.push(c);
    await tick();
    const box = document.querySelector('[data-testid="hand-paid-receipt"]')!;
    expect(box.textContent).toContain('Paid by our team');
    expect(box.querySelector('img')!.getAttribute('src')).toBe('https://receipts.test/receipt-1');
    expect(box.querySelector('[data-testid="hand-paid-receipt-link"]')).toBeNull();
  });

  it('shows an "Open the receipt" link instead of a broken picture when the browser cannot draw it (a PDF)', async () => {
    const c = new (CustomerWithdrawalStatus as unknown as new (o: { target: Element; props: unknown }) => Comp)({
      target: document.body,
      props: { withdrawal: paidByHand(), currentUserId: null, stalled: false },
    });
    mounted.push(c);
    await tick();

    document.querySelector('[data-testid="hand-paid-receipt"] img')!.dispatchEvent(new Event('error'));
    await tick();

    const box = document.querySelector('[data-testid="hand-paid-receipt"]')!;
    expect(box.querySelector('img')).toBeNull();
    const link = box.querySelector<HTMLAnchorElement>('[data-testid="hand-paid-receipt-link"]')!;
    expect(link.textContent).toContain('Open the receipt');
    expect(link.getAttribute('href')).toBe('https://receipts.test/receipt-1');
  });
});
