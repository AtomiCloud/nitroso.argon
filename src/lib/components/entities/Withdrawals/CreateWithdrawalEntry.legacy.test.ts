// @vitest-environment jsdom
/**
 * REVIEW PROBE for nitroso.argon PR #451 (head 110af3b), written by the review sub-ferret. NOT part of the PR.
 * 12 tests, all passing on 110af3b on 2026-12-21. It covers the path the PR leaves untested: the mid-sheet
 * handover to the classic form (sources reload / quote / create answer the flagged 409), the "no classic form
 * without the flag" rule on those paths, no loop / single sheet / scroll lock, the wallet-home variants, the
 * unresolved-create lock, and the classic form posting the classic body to POST /Withdrawal/{userId}.
 *
 * To adopt it: copy to src/lib/components/entities/Withdrawals/CreateWithdrawalEntry.legacy.test.ts
 * (the relative imports resolve from that directory) and run: bun run test:unit --run <that file>
 */
import { describe, it, expect, beforeAll, beforeEach, afterEach, vi, type Mock } from 'vitest';
import { tick } from 'svelte';
import { waitLocale } from 'svelte-i18n';
import type { WithdrawalQuoteRes, WithdrawalSourcesRes } from '$lib/api/core/data-contracts';
import { FEE_SPEC, SCENARIOS } from '$lib/api/pieces-mock/fixtures';
import { computeSourceQuote, problemBody } from '$lib/api/pieces-mock/server';

type Call = Mock<unknown[], Promise<unknown>>;
const mocks = vi.hoisted(() => ({
  sources: null as unknown as Call,
  quote: null as unknown as Call,
  create: null as unknown as Call,
  classic: null as unknown as Call,
  toastInfo: null as unknown as Mock<unknown[], void>,
  toastError: null as unknown as Mock<unknown[], void>,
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
    page: readable({ data: { locale: 'en' } }),
    navigating: readable(null),
    updated: readable(false),
  };
});
vi.mock('$app/navigation', () => ({
  invalidateAll: vi.fn(() => Promise.resolve()),
}));
vi.mock('svelte-sonner', () => ({
  toast: {
    info: (...a: unknown[]) => mocks.toastInfo(...a),
    error: (...a: unknown[]) => mocks.toastError(...a),
  },
}));
vi.mock('../../../../store', async () => {
  const { readable } = await import('svelte/store');
  return {
    api: readable({
      vWithdrawalSourcesDetail: (...a: unknown[]) => mocks.sources(...a),
      vWithdrawalSourceQuoteCreate: (...a: unknown[]) => mocks.quote(...a),
      vWithdrawalSourceCreate: (...a: unknown[]) => mocks.create(...a),
      vWithdrawalCreate: (...a: unknown[]) => mocks.classic(...a),
      vFeeDetail: () =>
        Promise.resolve({
          ok: true,
          status: 200,
          data: { percentage: 0, flatAmount: 0, cap: null },
        }),
      vWithdrawalSettingsCurrentDetail: () =>
        Promise.resolve({
          ok: true,
          status: 200,
          data: {
            cardRefundEnabled: true,
            payNowMode: 'FallbackOnly',
            sweepEnabled: false,
          },
        }),
      vWithdrawalRefundableDetail: () =>
        Promise.resolve({
          ok: true,
          status: 200,
          data: { pool: 100, windowDays: 90 },
        }),
    }),
  };
});

const { default: Entry } = await import('./CreateWithdrawalEntry.svelte');
const { resetCreateLockForTests } = await import('./pieces/create-lock');

const fn = (impl: (...a: never[]) => Promise<unknown>) => vi.fn(impl) as unknown as Call;
const ok = (data: unknown, status = 200) => Promise.resolve({ ok: true, status, data });
const fail = (status: number, body: unknown) => Promise.reject({ ok: false, status, error: body });

const VISA = 'card:visa-4242';
const LISTING: WithdrawalSourcesRes = {
  syncedAt: '2026-12-18T03:12:44Z',
  verified: true,
  feeSpec: FEE_SPEC,
  sources: [
    {
      key: VISA,
      kind: 'card',
      card: { brand: 'visa', last4: '4242' },
      available: 30,
      verified: true,
      availableUntil: null,
    },
    {
      key: 'paynow',
      kind: 'paynow',
      available: 26,
      verified: true,
      reasons: ['paynow_deposit'],
    },
  ],
};
function quoteOf(source: string, amount: number): WithdrawalQuoteRes {
  const r = computeSourceQuote({
    pieces: [...SCENARIOS.mixed.pieces],
    feeSpec: FEE_SPEC,
    source,
    amount,
    verified: true,
    salt: '0',
  });
  if (!('quote' in r)) throw new Error(r.problem);
  return r.quote;
}

/** zinc #133: 409 pieces_unavailable WITH the flag / WITHOUT it (today's refusal) */
const flagged = () => fail(409, problemBody('pieces_unavailable', { legacyWithdrawal: true }));
const plain = () => fail(409, problemBody('pieces_unavailable'));

let c: InstanceType<typeof Entry> | null = null;
async function settle(ms = 0) {
  if (ms) await new Promise(r => setTimeout(r, ms));
  for (let i = 0; i < 6; i++) {
    await new Promise(r => setTimeout(r, 0));
    await tick();
  }
}
const settleQuote = () => settle(450);
const text = () => document.body.textContent ?? '';
const q = <T extends Element>(sel: string) => document.querySelector<T>(sel);
const classic = () => q('[data-testid="legacy-confirm"]');
const piecesConfirm = () => q<HTMLButtonElement>('[data-testid="confirm"]');
const dialogs = () => document.querySelectorAll('[role="dialog"]').length;

type Props = {
  userId: string;
  wallet: unknown;
  open?: boolean;
  showTrigger?: boolean;
};
async function mount(props: Props = { userId: 'u1', wallet: { usable: 100 } }) {
  c = new Entry({ target: document.body, props: props as never });
  await settle();
}
function trigger(): HTMLButtonElement {
  const t = [...document.querySelectorAll<HTMLButtonElement>('button')].find(b =>
    b.textContent?.includes('Make a Withdrawal'),
  );
  expect(t, 'trigger').toBeTruthy();
  return t!;
}
async function openSheet() {
  trigger().click();
  await settle();
}
async function toAmount() {
  const next = q<HTMLButtonElement>('[data-testid="source-continue"]');
  if (next) {
    next.click();
    await settle();
  }
}
const amountValue = () => q<HTMLElement>('[data-testid="amount-display"]')?.dataset.value ?? '';
/** type on whichever sheet is open (both use the same keypad) */
async function tap(value: string) {
  await toAmount();
  for (let i = amountValue().length; i > 0; i--) q<HTMLButtonElement>('[data-key="backspace"]')!.click();
  for (const ch of value) q<HTMLButtonElement>(`[data-key="${ch}"]`)!.click();
  await settle();
}

beforeAll(async () => {
  await waitLocale('en');
});
beforeEach(() => {
  sessionStorage.clear();
  resetCreateLockForTests();
  mocks.sources = fn(() => ok(LISTING));
  mocks.quote = fn((_v: unknown, body: unknown) => {
    const b = body as { source: string; amount: number };
    return ok(quoteOf(b.source, b.amount));
  });
  mocks.create = fn(() => ok({}));
  mocks.classic = fn(() => fail(400, problemBody('amount_invalid')));
  mocks.toastInfo = vi.fn();
  mocks.toastError = vi.fn();
});
afterEach(() => {
  c?.$destroy();
  c = null;
  document.body.innerHTML = '';
  document.body.style.overflow = '';
});

describe('r451: mid-sheet handover (the PR has no test for this path)', () => {
  it('sources reload answers the flagged 409 → the classic sheet replaces the pieces sheet, once, and it posts to the legacy endpoint', async () => {
    let n = 0;
    mocks.sources = fn(() => (++n === 1 ? ok(LISTING) : flagged()));
    await mount();
    expect(mocks.sources).toHaveBeenCalledTimes(1);
    await openSheet();
    expect(mocks.sources).toHaveBeenCalledTimes(2);
    expect(classic()).not.toBeNull();
    expect(piecesConfirm()).toBeNull();
    expect(q('[data-testid="sources"]')).toBeNull();
    expect(q('[data-testid="sources-failed"]')).toBeNull();
    expect(text()).not.toContain('contact support');
    expect(dialogs()).toBe(1);
    expect(document.body.style.overflow).toBe('hidden');
    await settle(600);
    // no loop: nothing re-probes
    expect(mocks.sources).toHaveBeenCalledTimes(2);
    expect(dialogs()).toBe(1);

    // the classic form posts the classic body to POST /Withdrawal/{userId}
    await tap('30');
    await settle();
    expect((classic() as HTMLButtonElement).disabled).toBe(false);
    (classic() as HTMLButtonElement).click();
    await settle();
    expect(mocks.classic).toHaveBeenCalledTimes(1);
    expect(mocks.classic.mock.calls[0].slice(0, 2)).toEqual(['u1', '1.0']);
    expect(mocks.classic.mock.calls[0][2]).toEqual({
      amount: 30,
      method: 'CardRefund',
    });
    expect(mocks.create).not.toHaveBeenCalled();
  });

  it('sources reload answers the PLAIN 409 → stays on the pieces sheet with today’s message', async () => {
    let n = 0;
    mocks.sources = fn(() => (++n === 1 ? ok(LISTING) : plain()));
    await mount();
    await openSheet();
    expect(classic()).toBeNull();
    expect(q('[data-testid="sources-failed"]')!.textContent).toContain('contact support');
    expect(dialogs()).toBe(1);
    expect(mocks.sources).toHaveBeenCalledTimes(2);
    await settle(300);
    expect(classic()).toBeNull();
  });

  it('quote answers the flagged 409 → the classic sheet', async () => {
    mocks.quote = fn(() => flagged());
    await mount();
    await openSheet();
    await tap('30');
    await settleQuote();
    expect(mocks.quote).toHaveBeenCalledTimes(1);
    expect(classic()).not.toBeNull();
    expect(q('[data-testid="quote-line-error"]')).toBeNull();
    expect(text()).not.toContain('contact support');
    expect(dialogs()).toBe(1);
    expect(mocks.sources).toHaveBeenCalledTimes(2);
  });

  it('quote answers the PLAIN 409 → the quote line says contact support, no classic form', async () => {
    mocks.quote = fn(() => plain());
    await mount();
    await openSheet();
    await tap('30');
    await settleQuote();
    expect(classic()).toBeNull();
    expect(q('[data-testid="quote-line-error"]')!.textContent).toContain('contact support');
    expect(dialogs()).toBe(1);
  });

  it('create is refused with the flagged 409 → the classic sheet, the create lock cleared', async () => {
    mocks.create = fn(() => flagged());
    await mount();
    await openSheet();
    await tap('30');
    await settleQuote();
    expect(piecesConfirm()!.disabled).toBe(false);
    piecesConfirm()!.click();
    await settle();
    expect(mocks.create).toHaveBeenCalledTimes(1);
    expect(classic()).not.toBeNull();
    expect(q('[data-testid="create-failed-safe"]')).toBeNull();
    expect(q('[data-testid="legacy-blocked"]')).toBeNull();
    expect(q('[data-testid="create-locked"]')).toBeNull();
    expect(sessionStorage.length).toBe(0);
    expect(dialogs()).toBe(1);
    expect(mocks.toastInfo).toHaveBeenCalledWith(
      'Your withdrawal did not go through. Nothing was withdrawn. Please try again.',
    );
    expect(mocks.toastError).not.toHaveBeenCalled();
  });

  it('create is refused with the PLAIN 409 → "nothing was withdrawn" + contact support, no classic form', async () => {
    mocks.create = fn(() => plain());
    await mount();
    await openSheet();
    await tap('30');
    await settleQuote();
    piecesConfirm()!.click();
    await settle();
    expect(q('[data-testid="create-failed-safe"]')).not.toBeNull();
    expect(q('[data-testid="create-problem"]')!.textContent).toContain('contact support');
    expect(classic()).toBeNull();
    expect(sessionStorage.length).toBe(0);
  });

  it('create answers a NON-409 that carries the flag (400) → unknown outcome, locked, never the classic form', async () => {
    mocks.create = fn(() => fail(400, problemBody('pieces_unavailable', { legacyWithdrawal: true })));
    await mount();
    await openSheet();
    await tap('30');
    await settleQuote();
    piecesConfirm()!.click();
    await settle();
    expect(classic()).toBeNull();
    expect(q('[data-testid="create-locked"]')).not.toBeNull();
    expect(sessionStorage.length).toBe(1);
  });

  it('after the handover the classic form stays: close and reopen never re-probes; scroll unlocks on close', async () => {
    let n = 0;
    mocks.sources = fn(() => (++n === 1 ? ok(LISTING) : flagged()));
    await mount();
    await openSheet();
    expect(classic()).not.toBeNull();
    expect(document.body.style.overflow).toBe('hidden');
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    await settle();
    expect(dialogs()).toBe(0);
    expect(document.body.style.overflow).toBe('');
    await openSheet();
    expect(classic()).not.toBeNull();
    expect(q('[data-testid="sources"]')).toBeNull();
    expect(mocks.sources).toHaveBeenCalledTimes(2);
  });
});

describe('r451: wallet home (no trigger, the header opens the sheet)', () => {
  it('opened while the probe is in flight; the probe answers the flagged 409 → the classic sheet opens by itself', async () => {
    let reject: (v: unknown) => void = () => {};
    mocks.sources = fn(() => new Promise((_r, j) => (reject = j)));
    c = new Entry({
      target: document.body,
      props: {
        userId: 'u1',
        wallet: { usable: 100 },
        open: true,
        showTrigger: false,
      } as never,
    });
    await settle();
    expect(q('[data-testid="withdraw-sheet"]')).not.toBeNull();
    expect(classic()).toBeNull();
    reject({
      ok: false,
      status: 409,
      error: problemBody('pieces_unavailable', { legacyWithdrawal: true }),
    });
    await settle();
    expect(classic()).not.toBeNull();
    expect(dialogs()).toBe(1);
    expect(text()).not.toContain('contact support');
    expect(document.body.style.overflow).toBe('hidden');
  });

  it('opened while the probe is in flight; the probe answers the PLAIN 409 → the sheet says contact support', async () => {
    let reject: (v: unknown) => void = () => {};
    mocks.sources = fn(() => new Promise((_r, j) => (reject = j)));
    c = new Entry({
      target: document.body,
      props: {
        userId: 'u1',
        wallet: { usable: 100 },
        open: true,
        showTrigger: false,
      } as never,
    });
    await settle();
    expect(q('[data-testid="withdraw-sheet"]')).not.toBeNull();
    reject({
      ok: false,
      status: 409,
      error: problemBody('pieces_unavailable'),
    });
    await settle();
    expect(classic()).toBeNull();
    expect(q('[role="alert"]')!.textContent).toContain('contact support');
    expect(dialogs()).toBe(1);
  });

  it('the header opens a healthy sheet; the reload answers the flagged 409 → the classic sheet takes over', async () => {
    let n = 0;
    mocks.sources = fn(() => (++n === 1 ? ok(LISTING) : flagged()));
    c = new Entry({
      target: document.body,
      props: {
        userId: 'u1',
        wallet: { usable: 100 },
        open: false,
        showTrigger: false,
      } as never,
    });
    await settle();
    expect(mocks.sources).toHaveBeenCalledTimes(1);
    expect(dialogs()).toBe(0);
    c.$set({ open: true });
    await settle();
    expect(mocks.sources).toHaveBeenCalledTimes(2);
    expect(classic()).not.toBeNull();
    expect(dialogs()).toBe(1);
    expect(text()).not.toContain('contact support');
  });
});

describe('r451: the flag never bypasses the unresolved-create lock', () => {
  it('flagged 409 + an unresolved pieces create → the classic form is blocked until it is settled', async () => {
    sessionStorage.setItem(
      'withdrawal-create-unresolved:u1',
      JSON.stringify({
        req: {
          source: VISA,
          amount: 30,
          quoteHash: 'h',
          clientRequestId: 'cccccccc-0000-4000-8000-000000000001',
        },
        totalGross: 30,
        startedAt: new Date().toISOString(),
      }),
    );
    mocks.sources = fn(() => flagged());
    await mount();
    expect(q('[data-testid="legacy-blocked"]')).not.toBeNull();
    expect((q('[data-testid="legacy-blocked"]') as HTMLButtonElement).disabled).toBe(true);
    expect(dialogs()).toBe(0);
  });
});
