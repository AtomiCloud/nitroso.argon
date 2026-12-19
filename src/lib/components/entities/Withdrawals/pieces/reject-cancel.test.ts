// @vitest-environment jsdom
/**
 * Pieces withdrawals: who sees Reject and Cancel, mirroring zinc's LegService.Restore.
 *   - Reject (admin only): Pending / RequireManualIntervention / Processing-while-returning, and no leg that
 *     has settled, may still move money, is held for manual resolution or has an open late settlement.
 *   - Cancel: the OWNER's own action (zinc cancels for the caller only), Pending with untouched legs.
 */
import { describe, it, expect, beforeAll, afterEach, vi } from 'vitest';
import { tick } from 'svelte';
import { waitLocale } from 'svelte-i18n';
import type { WithdrawalLegRes, WithdrawalRes } from '$lib/api/core/data-contracts';
import { USER_ID, WID, WITHDRAWALS } from '$lib/api/pieces-mock/fixtures';

vi.mock('$app/stores', async () => {
  const { readable } = await import('svelte/store');
  return { page: readable({ data: { locale: 'en' } }), navigating: readable(null), updated: readable(false) };
});
vi.mock('$app/navigation', () => ({ invalidateAll: vi.fn(() => Promise.resolve()) }));
vi.mock('svelte-sonner', () => ({ toast: { info: vi.fn(), error: vi.fn() } }));
vi.mock('../../../../../store', async () => {
  const { readable } = await import('svelte/store');
  return { api: readable({ vWithdrawalDetail2: vi.fn(() => Promise.resolve({ ok: true, data: null })) }) };
});

const { canCancelPieces, canRejectPieces } = await import('./legs');
const { default: AdminWithdrawal } = await import('./AdminWithdrawal.svelte');
const { default: CustomerWithdrawalStatus } = await import('../CustomerWithdrawalStatus.svelte');

const OTHER = 'ffffffff-0000-4000-8000-0000000000ff';
const w = (id: string): WithdrawalRes => WITHDRAWALS[id]();
const withStatus = (x: WithdrawalRes, status: string, manualReason: string | null = null): WithdrawalRes => ({
  ...x,
  principal: { ...x.principal, status: { ...x.principal.status, status: status as never }, manualReason },
});
const withLegs = (x: WithdrawalRes, f: (l: WithdrawalLegRes[]) => WithdrawalLegRes[]): WithdrawalRes => ({
  ...x,
  legs: f(x.legs ?? []),
});
const pending = () => w(WID.mixed);

describe('canRejectPieces mirrors zinc Reject', () => {
  it('Pending with no leg sent: yes', () => expect(canRejectPieces(pending())).toBe(true));
  it('RequireManualIntervention with only a proven-failed leg: yes', () =>
    expect(canRejectPieces(w(WID.cardFailed))).toBe(true));
  it('a PayNow-details-required RMI (card leg switched): yes', () =>
    expect(canRejectPieces(w(WID.detailsRequired))).toBe(true));
  it('Processing while a failed card leg returns to the wallet: yes', () => {
    const failed = withLegs(w(WID.singleCard), l =>
      l.map(g => ({ ...g, status: 'Failed' as const, definitivelyFailed: true })),
    );
    const x = withStatus(failed, 'Processing', 'card_refund_returning');
    expect(canRejectPieces(x)).toBe(true);
  });
  it('Processing while returning but another leg already completed: no', () => {
    expect(canRejectPieces(withStatus(w(WID.singleReturned), 'Processing', 'card_refund_returning'))).toBe(false);
  });
  it('plain Processing (money may be moving): no', () => {
    expect(canRejectPieces(withStatus(pending(), 'Processing'))).toBe(false);
  });
  it('Completed / Rejected / Cancel: no', () => {
    expect(canRejectPieces(w(WID.completed))).toBe(false);
    expect(canRejectPieces(withStatus(pending(), 'Rejected'))).toBe(false);
    expect(canRejectPieces(withStatus(pending(), 'Cancel'))).toBe(false);
  });
  it('a leg already sent (Processing / Completed): no', () => {
    expect(canRejectPieces(withLegs(pending(), l => [{ ...l[0], status: 'Processing' }, l[1]]))).toBe(false);
    expect(canRejectPieces(withLegs(pending(), l => [{ ...l[0], status: 'Completed' }, l[1]]))).toBe(false);
  });
  it('a started, unproven attempt (refund created, not definitively failed): no', () => {
    const sent = withLegs(pending(), l => [
      {
        ...l[0],
        refund: { paymentIntentId: 'i', amount: 10, status: 'Created', createdAt: '2026-12-18T03:20:00Z' } as never,
      },
      l[1],
    ]);
    expect(canRejectPieces(sent)).toBe(false);
  });
  it('post-settlement failure: no', () => {
    expect(canRejectPieces(withLegs(pending(), l => [{ ...l[0], postSettlementFailure: true }, l[1]]))).toBe(false);
  });
  it('a failed leg held for manual resolution: no', () => {
    const x = withLegs(w(WID.cardFailed), l => l.map(g => (g.status === 'Failed' ? { ...g, manualClaimed: true } : g)));
    expect(canRejectPieces(x)).toBe(false);
  });
  it('an open late settlement: no', () => {
    expect(canRejectPieces(withLegs(pending(), l => [{ ...l[0], lateSettlementOpen: true }, l[1]]))).toBe(false);
  });
  it('not a Pieces withdrawal: no', () => expect(canRejectPieces(w(WID.legacy))).toBe(false));
});

describe('canCancelPieces is the owner only', () => {
  it('owner, Pending, nothing sent: yes', () => expect(canCancelPieces(pending(), USER_ID)).toBe(true));
  it('someone else (an admin on another user) or nobody signed in: no', () => {
    expect(canCancelPieces(pending(), OTHER)).toBe(false);
    expect(canCancelPieces(pending(), null)).toBe(false);
    expect(canCancelPieces(pending(), undefined)).toBe(false);
  });
  it('owner but sent / Processing / Completed / Rejected: no', () => {
    expect(
      canCancelPieces(
        withLegs(pending(), l => [{ ...l[0], status: 'Processing' }, l[1]]),
        USER_ID,
      ),
    ).toBe(false);
    expect(canCancelPieces(withStatus(pending(), 'Processing'), USER_ID)).toBe(false);
    expect(canCancelPieces(w(WID.completed), USER_ID)).toBe(false);
    expect(canCancelPieces(withStatus(pending(), 'Rejected'), USER_ID)).toBe(false);
  });
});

// ---- rendered: the buttons themselves -------------------------------------------------------------

type Comp = { $destroy(): void };
const mounted: Comp[] = [];
async function show(x: WithdrawalRes, currentUserId: string | null) {
  // the admin panel (the customer's cancel lives in CustomerWithdrawalStatus, see status-render.test.ts)
  const c = new (AdminWithdrawal as unknown as new (o: { target: Element; props: Record<string, unknown> }) => Comp)({
    target: document.body,
    props: { withdrawal: x, currentUserId },
  });
  mounted.push(c);
  await tick();
  const labels = [...document.querySelectorAll('button')].map(b => b.textContent?.trim());
  return { reject: labels.includes('Reject'), cancel: labels.includes('Cancel') };
}

beforeAll(async () => {
  await waitLocale('en');
});
afterEach(() => {
  while (mounted.length) mounted.pop()!.$destroy();
  document.body.innerHTML = '';
});

describe('rendered matrix', () => {
  it('admin + own pending: Reject and Cancel', async () => {
    expect(await show(pending(), USER_ID)).toEqual({ reject: true, cancel: true });
  });
  it("admin + someone else's pending: Reject only", async () => {
    expect(await show(pending(), OTHER)).toEqual({ reject: true, cancel: false });
  });
  it('sent / Processing / Completed / Rejected: neither, for an admin who owns it', async () => {
    const sent = withLegs(withStatus(pending(), 'Processing'), l => [{ ...l[0], status: 'Processing' }, l[1]]);
    expect(await show(sent, USER_ID)).toEqual({ reject: false, cancel: false });
    document.body.innerHTML = '';
    expect(await show(w(WID.completed), USER_ID)).toEqual({ reject: false, cancel: false });
    document.body.innerHTML = '';
    expect(await show(withStatus(pending(), 'Rejected'), USER_ID)).toEqual({ reject: false, cancel: false });
  });
  it('parked RMI (failed leg only): admin gets Reject, nobody gets Cancel', async () => {
    expect(await show(w(WID.cardFailed), USER_ID)).toEqual({ reject: true, cancel: false });
  });
});

describe('rendered: the customer view', () => {
  it('customer + own pending: Cancel only, never Reject', async () => {
    const c = new (CustomerWithdrawalStatus as unknown as new (o: {
      target: Element;
      props: Record<string, unknown>;
    }) => Comp)({
      target: document.body,
      props: { withdrawal: pending(), currentUserId: USER_ID },
    });
    mounted.push(c);
    await tick();
    const labels = [...document.querySelectorAll('button')].map(b => b.textContent?.trim() ?? '');
    expect(document.querySelector('[data-testid="status-cancel"]')).not.toBeNull();
    expect(labels.some(l => /^Reject/.test(l))).toBe(false);
  });
});
