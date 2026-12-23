// @vitest-environment jsdom
/**
 * A held PayNow part whose failed transfer Airwallex then PAID is parked for finance. An owner closes it with a reason (zinc proves the
 * transfer PAID with a fresh read); a plain admin only sees why it is parked.
 */
import { afterEach, beforeAll, describe, expect, it, vi, type Mock } from 'vitest';
import { toast } from 'svelte-sonner';
import { tick } from 'svelte';
import { waitLocale } from 'svelte-i18n';
import type { WithdrawalLegRes, WithdrawalRes } from '$lib/api/core/data-contracts';
import { WID, WITHDRAWALS, failedPayout } from '$lib/api/pieces-mock/fixtures';
import { RESOLVE_NOTE_MIN, isPaidAfterFailure, isParkedHeldPayNow, resolveNoteOk } from './pay-by-hand';
import { manualLegActionGate } from './legs';
import { ABUSE_PROBLEM_STATUS, PIECES_PROBLEM_CODES } from './problem';
import en from '$lib/i18n/locales/en.json';
import ms from '$lib/i18n/locales/ms.json';
import zh from '$lib/i18n/locales/zh.json';

/* eslint-disable @typescript-eslint/no-explicit-any */
const m = vi.hoisted(() => ({
  resolve: null as unknown as Mock<any[], any>,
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
      vWithdrawalLegResolvePaidAfterFailureCreate: (...a: unknown[]) => m.resolve(...a),
      vWithdrawalDetail2: (...a: unknown[]) => m.detail(...a),
    }),
  };
});

const { default: ResolvePaidAfterFailure } = await import('./ResolvePaidAfterFailure.svelte');
type Comp = { $destroy(): void; $on(e: string, f: (x: unknown) => void): void };
const mounted: Comp[] = [];
const mount = (props: Record<string, unknown>) => {
  const c = new (ResolvePaidAfterFailure as unknown as new (o: { target: Element; props: unknown }) => Comp)({
    target: document.body,
    props,
  });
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

beforeAll(async () => {
  await waitLocale('en');
});
afterEach(() => {
  while (mounted.length) mounted.pop()!.$destroy();
  document.body.innerHTML = '';
});

const parked = (): { w: WithdrawalRes; leg: WithdrawalLegRes } => {
  const w = WITHDRAWALS[WID.payNowOnly]();
  const leg = w.legs!.find(l => l.rail === 'PayNow' && !l.absorbedByFee)!;
  Object.assign(leg, {
    status: 'Failed',
    postSettlementFailure: true,
    handHeld: true,
    handHeldBy: 'admin-1',
    payout: {
      ...failedPayout,
      postSettlementFailure: true,
      definitivelyFailed: false,
      gatewayStatus: 'PAID',
      lastError: null,
    },
  });
  return { w, leg };
};

describe('isPaidAfterFailure', () => {
  it('is the parked PayNow part whose payout says PAID or SETTLED, not a genuine PAID-then-FAILED one', () => {
    const { leg } = parked();
    expect(isPaidAfterFailure(leg)).toBe(true);
    expect(isPaidAfterFailure({ ...leg, payout: { ...leg.payout!, gatewayStatus: 'settled' } })).toBe(true);
    expect(isPaidAfterFailure({ ...leg, payout: { ...leg.payout!, gatewayStatus: 'FAILED' } })).toBe(false);
    expect(isPaidAfterFailure({ ...leg, postSettlementFailure: false })).toBe(false);
    expect(isPaidAfterFailure({ ...leg, status: 'Completed' })).toBe(false);
    expect(isPaidAfterFailure({ ...leg, rail: 'Card' })).toBe(false);
  });
  it('the reason needs 10 to 500 characters', () => {
    expect(resolveNoteOk('x'.repeat(RESOLVE_NOTE_MIN - 1))).toBe(false);
    expect(resolveNoteOk('  ' + 'x'.repeat(RESOLVE_NOTE_MIN) + '  ')).toBe(true);
    expect(resolveNoteOk('x'.repeat(501))).toBe(false);
  });
});

describe('the Resolve control', () => {
  it('a plain admin sees why it is parked and that an owner must resolve it', async () => {
    const { w, leg } = parked();
    mount({ withdrawal: w, leg, viewerIsOwner: false });
    await settle();
    expect(q(`paid-after-failure-${leg.id}`)!.textContent).toContain('Airwallex paid this part');
    expect(q('resolve-paid-owner-only')).not.toBeNull();
    expect(q('resolve-paid-trigger')).toBeNull();
  });
  it('an owner types a reason and it is sent as the note; the withdrawal is read again', async () => {
    const { w, leg } = parked();
    m.resolve = vi.fn(() => Promise.resolve({ data: w, status: 200 }));
    m.detail = vi.fn(() => Promise.resolve({ ok: true, data: w }));
    const c = mount({ withdrawal: w, leg, viewerIsOwner: true });
    const updated = vi.fn();
    c.$on('updated', updated);
    await settle();
    q('resolve-paid-trigger')!.click();
    await settle();
    const submit = q('resolve-paid-submit') as HTMLButtonElement;
    expect(submit.disabled).toBe(true);
    type('resolve-paid-note', 'short');
    await settle();
    expect(submit.disabled).toBe(true);
    type('resolve-paid-note', '  Airwallex paid it, I recovered the extra cash  ');
    await settle();
    expect(submit.disabled).toBe(false);
    submit.click();
    await settle();
    expect(m.resolve.mock.calls[0].slice(0, 4)).toEqual([
      w.principal.id,
      leg.id,
      '1.0',
      { note: 'Airwallex paid it, I recovered the extra cash' },
    ]);
    expect(m.detail).toHaveBeenCalled();
    expect(updated).toHaveBeenCalled();
  });
  it('a refusal is explained in plain words and nothing is closed', async () => {
    const { w, leg } = parked();
    m.resolve = vi.fn(() =>
      Promise.reject({ status: 409, error: { type: 'https://zinc.test/problems/paid_not_confirmed', title: 'x' } }),
    ) as unknown as Mock<any[], any>;
    m.detail = vi.fn(() => Promise.resolve({ ok: true, data: w }));
    mount({ withdrawal: w, leg, viewerIsOwner: true });
    await settle();
    q('resolve-paid-trigger')!.click();
    await settle();
    type('resolve-paid-note', 'Airwallex paid it, confirmed in the dashboard');
    await settle();
    (q('resolve-paid-submit') as HTMLButtonElement).click();
    await settle();
    expect(q('resolve-paid-problem')!.textContent).toContain('neither paid nor failed');
  });
});

describe('the parked family and the late settlement of a PayNow part (combined round)', () => {
  it('a held PayNow part with a post-settlement failure is parked whether the word is PAID or FAILED; a normal one (no hold) is not', () => {
    const { leg } = parked();
    expect(isParkedHeldPayNow(leg)).toBe(true);
    const failedAgain = { ...leg, payout: { ...leg.payout!, gatewayStatus: 'FAILED' } };
    expect(isParkedHeldPayNow(failedAgain)).toBe(true);
    expect(isPaidAfterFailure(failedAgain)).toBe(false);
    expect(isParkedHeldPayNow({ ...leg, handHeld: false })).toBe(false);
  });
  it('a part that failed again says so, and the owner can still open the resolve dialog', async () => {
    const { w, leg } = parked();
    leg.payout = { ...leg.payout!, gatewayStatus: 'FAILED' };
    mount({ withdrawal: w, leg, viewerIsOwner: true });
    await settle();
    expect(q(`paid-after-failure-${leg.id}`)!.textContent).toContain('paid and then failed again');
    expect(q('resolve-paid-trigger')).not.toBeNull();
  });
  it('a PayNow part paid by hand that Airwallex paid later can be resolved as a late settlement (any rail)', () => {
    const w = WITHDRAWALS[WID.payNowOnly]();
    const leg = w.legs!.find(l => l.rail === 'PayNow' && !l.absorbedByFee)!;
    Object.assign(leg, { status: 'Completed', lateSettlementOpen: true });
    expect(manualLegActionGate(w, leg.id, 'resolveLate', 'ready')).toEqual({ allowed: true, reason: null });
  });
  it('a lost answer never claims that nothing changed', async () => {
    const { w, leg } = parked();
    m.resolve = vi.fn(() => Promise.reject(new Error('network'))) as unknown as Mock<any[], any>;
    m.detail = vi.fn(() => Promise.resolve({ ok: true, data: w }));
    mount({ withdrawal: w, leg, viewerIsOwner: true });
    await settle();
    q('resolve-paid-trigger')!.click();
    await settle();
    type('resolve-paid-note', 'Airwallex paid it, confirmed in the dashboard');
    await settle();
    (q('resolve-paid-submit') as HTMLButtonElement).click();
    await settle();
    const text = q('resolve-paid-problem')!.textContent ?? '';
    expect(text).toContain('Outcome unknown');
    expect(text).not.toContain('Nothing was changed');
  });
});
describe('R3: after FAILED-again the page never says the customer was paid', () => {
  const open = async (owner: boolean, word: 'PAID' | 'FAILED') => {
    const { w, leg } = parked();
    leg.payout = { ...leg.payout!, gatewayStatus: word };
    return { w, leg };
  };
  it('the neutral button and title are used when the word is FAILED, the PAID ones when it is PAID', async () => {
    const f = await open(true, 'FAILED');
    mount({ withdrawal: f.w, leg: f.leg, viewerIsOwner: true });
    await settle();
    expect(q('resolve-paid-trigger')!.textContent).toContain('Check with Airwallex');
    expect(q('resolve-paid-trigger')!.textContent).not.toContain('Airwallex paid it');
  });
  it('a resolve that returns the part still Failed says the customer has NOT been paid', async () => {
    const { w, leg } = await open(true, 'PAID');
    const back = structuredClone(w);
    Object.assign(back.legs!.find(l => l.id === leg.id)!, { postSettlementFailure: false });
    m.resolve = vi.fn(() => Promise.resolve({ data: back, status: 200 }));
    m.detail = vi.fn(() => Promise.resolve({ ok: true, data: back }));
    vi.mocked(toast.info).mockClear();
    mount({ withdrawal: w, leg, viewerIsOwner: true });
    await settle();
    q('resolve-paid-trigger')!.click();
    await settle();
    type('resolve-paid-note', 'Airwallex failed it again, I checked');
    await settle();
    (q('resolve-paid-submit') as HTMLButtonElement).click();
    await settle();
    const said = vi
      .mocked(toast.info)
      .mock.calls.map(c => String(c[0]))
      .join(' | ');
    expect(said).toContain('has not been paid');
    expect(said).not.toContain('is paid by Airwallex');
  });
  // romel's final review: a success body that cannot be read, or that has no such part, is NOT a confirmed failure
  for (const [name, body] of [
    ['an unreadable success body', (): object => ({ not: 'a withdrawal' })],
    [
      'a success body without the part',
      (w: WithdrawalRes, leg: WithdrawalLegRes) => ({
        ...structuredClone(w),
        legs: structuredClone(w).legs!.filter(l => l.id !== leg.id),
      }),
    ],
    ['an empty success body', (): null => null],
  ] as const) {
    it(`${name} says the outcome is unknown, never "has not been paid" or "paid by Airwallex"`, async () => {
      const { w, leg } = await open(true, 'PAID');
      m.resolve = vi.fn(() =>
        Promise.resolve({ data: (body as (w: WithdrawalRes, l: WithdrawalLegRes) => unknown)(w, leg), status: 200 }),
      );
      m.detail = vi.fn(() => Promise.resolve({ ok: true, data: w }));
      vi.mocked(toast.info).mockClear();
      mount({ withdrawal: w, leg, viewerIsOwner: true });
      await settle();
      q('resolve-paid-trigger')!.click();
      await settle();
      type('resolve-paid-note', 'Airwallex paid it, confirmed in the dashboard');
      await settle();
      (q('resolve-paid-submit') as HTMLButtonElement).click();
      await settle();
      const said = vi
        .mocked(toast.info)
        .mock.calls.map(c => String(c[0]))
        .join(' | ');
      expect(said).toContain('Outcome unknown');
      expect(said).not.toContain('has not been paid');
      expect(said).not.toContain('paid by Airwallex');
    });
  }
  it('a resolve that completes the part says it is paid by Airwallex', async () => {
    const { w, leg } = await open(true, 'PAID');
    const done = structuredClone(w);
    Object.assign(done.legs!.find(l => l.id === leg.id)!, {
      status: 'Completed',
      postSettlementFailure: false,
      handHeld: false,
    });
    m.resolve = vi.fn(() => Promise.resolve({ data: done, status: 200 }));
    m.detail = vi.fn(() => Promise.resolve({ ok: true, data: done }));
    vi.mocked(toast.info).mockClear();
    mount({ withdrawal: w, leg, viewerIsOwner: true });
    await settle();
    q('resolve-paid-trigger')!.click();
    await settle();
    type('resolve-paid-note', 'Airwallex paid it, confirmed in the dashboard');
    await settle();
    (q('resolve-paid-submit') as HTMLButtonElement).click();
    await settle();
    expect(
      vi
        .mocked(toast.info)
        .mock.calls.map(c => String(c[0]))
        .join(' | '),
    ).toContain('paid by Airwallex');
  });
});

describe('refund_outcome_pending, refund_outcome_changed and late_settlement_open are plain words in every language', () => {
  it('maps both codes (zinc answers 409) to a message in en, ms and zh', () => {
    // problem + the three catalogs are imported at the top: loading them inside the test could pass its
    // 5 s limit when the whole suite runs at once
    expect((ABUSE_PROBLEM_STATUS as Record<string, number>).refund_outcome_pending).toBe(409);
    expect((ABUSE_PROBLEM_STATUS as Record<string, number>).refund_outcome_changed).toBe(409);
    expect([...Object.keys(ABUSE_PROBLEM_STATUS), ...(PIECES_PROBLEM_CODES as string[])]).toContain(
      'late_settlement_open',
    );
    for (const [lang, catalog] of Object.entries({ en, ms, zh })) {
      const problems = (catalog as unknown as { withdrawals: { pieces: { problem: Record<string, unknown> } } })
        .withdrawals.pieces.problem;
      for (const code of ['refund_outcome_pending', 'refund_outcome_changed', 'late_settlement_open']) {
        // a string check first: toMatch(/\S{8,}/) alone passes for a MISSING key (it tests the text "undefined")
        const text = problems[code];
        expect(typeof text, `${lang} ${code}`).toBe('string');
        expect(text as string, `${lang} ${code}`).toMatch(/\S{8,}/);
      }
    }
  });
});
