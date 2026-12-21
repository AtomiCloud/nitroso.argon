// @vitest-environment jsdom
/**
 * The wording under a locked Approve, on the real components: a lock that is "ready" but not provably safe still
 * says so (legacy); the calm "sending" note never hides an Approve whose outcome we do not know (pieces).
 */
import { describe, it, expect, beforeAll, beforeEach, afterEach, vi, type Mock } from 'vitest';
import { tick } from 'svelte';
import { waitLocale } from 'svelte-i18n';
import type { WithdrawalPrincipalRes, WithdrawalRes } from '$lib/api/core/data-contracts';
import { WID, WITHDRAWALS } from '$lib/api/pieces-mock/fixtures';

/* eslint-disable @typescript-eslint/no-explicit-any */
const m = vi.hoisted(() => ({
  approve: null as unknown as Mock<any[], any>,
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
vi.mock('../../../../store', async () => {
  const { readable } = await import('svelte/store');
  return {
    api: readable({
      vFeeDetail: () => Promise.resolve({ ok: true, data: { percentage: 0, flatAmount: 0, cap: null } }),
      vWithdrawalApproveCreate: (...a: unknown[]) => m.approve(...a),
      vWithdrawalDetail2: (...a: unknown[]) => m.detail(...a),
    }),
  };
});

const { default: ApproveWithdrawal } = await import('./ApproveWithdrawal.svelte');
const { default: ApprovePieces } = await import('./pieces/ApprovePiecesWithdrawal.svelte');
const { writeApproveAttempt, attemptLegOf } = await import('./pieces/approve-attempt');

type Comp = { $destroy(): void };
const mounted: Comp[] = [];
const mount = (C: unknown, props: Record<string, unknown>) => {
  const c = new (C as new (o: { target: Element; props: unknown }) => Comp)({ target: document.body, props });
  mounted.push(c);
};
async function settle() {
  for (let i = 0; i < 8; i++) {
    await new Promise(r => setTimeout(r, 0));
    await tick();
  }
}
const q = (id: string) => document.querySelector<HTMLElement>(`[data-testid="${id}"]`);
const text = () => document.body.textContent ?? '';
const buttons = () => [...document.querySelectorAll<HTMLButtonElement>('button')];

let seq = 0;
const legacyPending = (payout: Record<string, unknown> | null): WithdrawalPrincipalRes =>
  ({
    id: `live-notice-legacy-${++seq}`,
    createAt: '2026-12-18T00:00:00Z',
    status: { status: 'Pending' },
    record: { amount: 50, method: 'PayNow', payNowNumber: '91234567' },
    payout,
    complete: null,
    payeeName: 'Tan Ah Kow',
  }) as unknown as WithdrawalPrincipalRes;

/** Processing, one leg already being sent, another still Pending: "Pay remaining" is allowed by the policy */
const payRemaining = (): WithdrawalRes => {
  const w = WITHDRAWALS[WID.mixed]();
  w.principal.id = `${w.principal.id}-live-notice-${++seq}`;
  w.principal.status = { status: 'Processing' } as never;
  w.legs![0].status = 'Processing';
  return w;
};

beforeAll(async () => {
  await waitLocale('en');
});
beforeEach(() => {
  m.approve = vi.fn().mockResolvedValue({ ok: true, data: {}, status: 200 });
  m.detail = vi.fn();
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
  while (mounted.length) mounted.pop()!.$destroy();
  document.body.innerHTML = '';
  sessionStorage.clear();
  vi.restoreAllMocks();
});

describe('legacy: a "ready" lock that the data does not prove safe', () => {
  const unfinished = {
    fee: 0,
    reconcileAttempts: 0,
    attempt: 1,
    definitivelyFailed: false,
    postSettlementFailure: false,
  };

  it.each([
    ['a payout that is not definitively failed', unfinished],
    ['a post-settlement failure', { ...unfinished, postSettlementFailure: true }],
  ])('%s: Approve is disabled AND says why, with a Refresh link', async (_n, payout) => {
    mount(ApproveWithdrawal, { withdrawal: legacyPending(payout) });
    await settle();
    const trigger = buttons().find(b => b.textContent?.includes('Approve & pay now'));
    expect(trigger!.disabled).toBe(true);
    expect(q('approval-notice')?.getAttribute('data-tone')).toBe('danger');
    expect(text()).toContain('Status unknown');
    expect(q('approval-refresh')?.textContent).toContain('Refresh now');
  });

  it('a clean Pending row (nothing sent yet) stays quiet and Approve is open', async () => {
    mount(ApproveWithdrawal, { withdrawal: legacyPending(null) });
    await settle();
    expect(q('approval-notice')).toBeNull();
    expect(buttons().find(b => b.textContent?.includes('Approve & pay now'))!.disabled).toBe(false);
  });
});

describe('Pieces: the calm note never hides an Approve whose outcome we do not know', () => {
  async function pressPayRemaining() {
    const trigger = buttons().find(b => b.textContent?.includes('Pay remaining'));
    expect(trigger, 'trigger').toBeTruthy();
    expect(trigger!.disabled).toBe(false);
    trigger!.click();
    await settle();
    const confirm = q('approve-confirm') as HTMLButtonElement | null;
    expect(confirm, 'confirm').toBeTruthy();
    expect(confirm!.disabled).toBe(false);
    confirm!.click();
    await settle();
  }

  it('approve accepted but the read-back fails, with ANOTHER leg in flight: red, not calm', async () => {
    const w = payRemaining();
    m.detail.mockResolvedValue({ ok: false });
    mount(ApprovePieces, { withdrawal: w });
    await settle();
    await pressPayRemaining();
    expect(m.approve).toHaveBeenCalledTimes(1);
    expect(q('approval-notice')?.getAttribute('data-tone')).toBe('danger');
    expect(text()).toContain('Status unknown');
    expect(text()).not.toContain('Sending to the bank');
  });

  it('approve accepted and the read-back works: no red note, the lock stays until the policy lets go', async () => {
    const w = payRemaining();
    // the read-back shows the pending leg started
    const after = structuredClone(w);
    after.legs![1].status = 'Processing';
    m.detail.mockResolvedValue({ ok: true, data: after });
    mount(ApprovePieces, { withdrawal: w });
    await settle();
    await pressPayRemaining();
    expect(q('approval-notice')?.getAttribute('data-tone') ?? 'calm').not.toBe('danger');
    expect(text()).not.toContain('Status unknown');
  });

  it('an unresolved earlier attempt whose legs do not show started, with an UNRELATED leg in flight: red', async () => {
    const w = payRemaining();
    // the earlier attempt submitted the still-Pending leg, which has not visibly moved
    writeApproveAttempt(w.principal.id, { legs: [attemptLegOf(w.legs![1])] });
    sessionStorage.setItem(`withdrawal-approval-unresolved:${w.principal.id}`, '1');
    mount(ApprovePieces, { withdrawal: w });
    await settle();
    expect(q('approval-notice')?.getAttribute('data-tone')).toBe('danger');
    expect(text()).toContain('Status unknown');
    expect(text()).not.toContain('Sending to the bank');
  });

  it('the same lock with the submitted leg visibly started and a leg in flight: calm', async () => {
    const w = payRemaining();
    writeApproveAttempt(w.principal.id, { legs: [attemptLegOf(w.legs![1])] });
    w.legs![1].status = 'Processing';
    sessionStorage.setItem(`withdrawal-approval-unresolved:${w.principal.id}`, '1');
    mount(ApprovePieces, { withdrawal: w });
    await settle();
    expect(q('approval-notice')?.getAttribute('data-tone')).toBe('calm');
    expect(text()).toContain('Your PayNow transfer is being prepared.');
  });

  it('releasing an attempt shows a spinner + label while it works, and a result toast', async () => {
    const w = payRemaining();
    writeApproveAttempt(w.principal.id, { legs: [attemptLegOf(w.legs![1])] });
    sessionStorage.setItem(`withdrawal-approval-unresolved:${w.principal.id}`, '1');
    let finish: (v: unknown) => void = () => {};
    m.detail.mockReturnValue(new Promise(r => (finish = r)));
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    mount(ApprovePieces, { withdrawal: w });
    await settle();
    const release = q('release-approve') as HTMLButtonElement;
    expect(release).toBeTruthy();
    release.click();
    await tick();
    const busy = q('release-approve') as HTMLButtonElement;
    expect(busy.disabled).toBe(true);
    expect(busy.textContent).toContain('Releasing…');
    finish({ ok: true, data: w });
    await settle();
    const { toast } = await import('svelte-sonner');
    expect((toast.info as Mock).mock.calls.length + (toast.error as Mock).mock.calls.length).toBeGreaterThan(0);
  });
});
