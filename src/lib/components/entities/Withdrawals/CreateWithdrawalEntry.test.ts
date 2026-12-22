// @vitest-environment jsdom
/**
 * The withdraw entry decides which form the customer gets from GET /Withdrawal/sources
 * (contract v2.0): pieces_not_enabled / 404 → the legacy dialog, a valid listing → the
 * single-source screen, anything else → an error with Retry (never a guess).
 */
import { describe, it, expect, beforeAll, beforeEach, afterEach, vi, type Mock } from 'vitest';
import { tick } from 'svelte';
import { waitLocale } from 'svelte-i18n';
import { FEE_SPEC } from '$lib/api/pieces-mock/fixtures';
import { problemBody } from '$lib/api/pieces-mock/server';

const mocks = vi.hoisted(() => ({ sources: null as unknown as Mock<unknown[], Promise<unknown>> }));
const ok = (data: unknown) => Promise.resolve({ ok: true, status: 200, data });
const fn = (impl: (...a: never[]) => Promise<unknown>) => vi.fn(impl) as unknown as Mock<unknown[], Promise<unknown>>;

// Under vitest's node conditions `svelte` resolves to its SSR runtime, where onMount is a no-op;
// the entry probes zinc from onMount, so use the client lifecycle (the compiled component is client code).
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
vi.mock('../../../../store', async () => {
  const { readable } = await import('svelte/store');
  return {
    api: readable({
      vWithdrawalSourcesDetail: (...a: unknown[]) => mocks.sources(...a),
      vWithdrawalSourceQuoteCreate: vi.fn(() => new Promise(() => {})),
      vFeeDetail: () => ok({ percentage: 0, flatAmount: 0, cap: null }),
      vWithdrawalSettingsCurrentDetail: () =>
        ok({ cardRefundEnabled: true, payNowMode: 'Enabled', sweepEnabled: false }),
      vWithdrawalRefundableDetail: () => ok({ pool: 0, windowDays: 90 }),
    }),
  };
});

const { default: Entry } = await import('./CreateWithdrawalEntry.svelte');
const { resetCreateLockForTests } = await import('./pieces/create-lock');

let c: InstanceType<typeof Entry> | null = null;
async function settle() {
  for (let i = 0; i < 6; i++) {
    await new Promise(r => setTimeout(r, 0));
    await tick();
  }
}
async function mountAndOpen() {
  c = new Entry({ target: document.body, props: { userId: 'u1', wallet: { usable: 100 } as never } });
  await settle();
  const trigger = [...document.querySelectorAll<HTMLButtonElement>('button')].find(
    b => b.textContent?.includes('Make a Withdrawal') && !b.disabled,
  );
  trigger?.click();
  await settle();
}

beforeAll(async () => {
  await waitLocale('en');
});
beforeEach(() => {
  sessionStorage.clear();
  resetCreateLockForTests();
});
afterEach(() => {
  c?.$destroy();
  c = null;
  document.body.innerHTML = '';
});

describe('CreateWithdrawalEntry (feature flag)', () => {
  it('400 pieces_not_enabled → the legacy dialog', async () => {
    mocks.sources = fn(() => Promise.reject({ status: 400, error: problemBody('pieces_not_enabled') }));
    await mountAndOpen();
    expect(document.querySelector('[data-testid="sources"]')).toBeNull();
    expect(document.querySelector('input[placeholder="8-digit PayNow mobile number"]')).not.toBeNull();
  });

  it('a valid listing → the single-source screen (one row per source)', async () => {
    mocks.sources = fn(() =>
      ok({
        syncedAt: '2026-12-18T03:12:44Z',
        verified: true,
        feeSpec: FEE_SPEC,
        sources: [{ key: 'paynow', kind: 'paynow', available: 26, verified: true, reasons: ['paynow_deposit'] }],
      }),
    );
    await mountAndOpen();
    // only PayNow: the sheet goes straight to the amount, with PayNow as the chosen box
    expect(document.querySelector('[data-testid="withdraw-sheet"]')).not.toBeNull();
    expect(document.querySelector('[data-testid="source-summary"]')!.textContent).toContain('PayNow');
  });

  it('a 5xx is an error with Retry, never the legacy form', async () => {
    mocks.sources = fn(() => Promise.reject({ status: 503, error: { title: 'down' } }));
    c = new Entry({ target: document.body, props: { userId: 'u1', wallet: { usable: 100 } as never } });
    await settle();
    expect(document.querySelector('[role="alert"]')).not.toBeNull();
    expect(document.querySelector('input[placeholder="8-digit PayNow mobile number"]')).toBeNull();
  });
});

describe('CreateWithdrawalEntry (zinc #133 classic fallback)', () => {
  it('409 pieces_unavailable with legacyWithdrawal → the classic dialog, no scary message', async () => {
    mocks.sources = fn(() =>
      Promise.reject({ status: 409, error: problemBody('pieces_unavailable', { legacyWithdrawal: true }) }),
    );
    await mountAndOpen();
    expect(document.querySelector('input[placeholder="8-digit PayNow mobile number"]')).not.toBeNull();
    expect(document.body.textContent).not.toContain('contact support');
  });

  it('409 pieces_unavailable without the flag keeps today’s message and no classic form', async () => {
    mocks.sources = fn(() => Promise.reject({ status: 409, error: problemBody('pieces_unavailable') }));
    c = new Entry({ target: document.body, props: { userId: 'u1', wallet: { usable: 100 } as never } });
    await settle();
    expect(document.querySelector('[role="alert"]')!.textContent).toContain('contact support');
    expect(document.querySelector('input[placeholder="8-digit PayNow mobile number"]')).toBeNull();
  });

  it('a non-409 error (503) with legacyWithdrawal in the body never opens the classic form', async () => {
    mocks.sources = fn(() =>
      Promise.reject({ status: 503, error: problemBody('pieces_unavailable', { legacyWithdrawal: true }) }),
    );
    c = new Entry({ target: document.body, props: { userId: 'u1', wallet: { usable: 100 } as never } });
    await settle();
    expect(document.querySelector('[role="alert"]')).not.toBeNull();
    expect(document.querySelector('input[placeholder="8-digit PayNow mobile number"]')).toBeNull();
  });
});
