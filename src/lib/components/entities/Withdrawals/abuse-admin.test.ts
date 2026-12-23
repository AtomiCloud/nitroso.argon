// @vitest-environment jsdom
/**
 * Admin screens after the zinc abuse fixes: the legacy parked-card Reject gate and Refresh button, the pieces
 * manual-claim and late-settlement controls (and the freeze reason), and the funding-losses page.
 */
import { describe, it, expect, beforeAll, afterEach, vi, type Mock } from 'vitest';
import { tick } from 'svelte';
import { waitLocale } from 'svelte-i18n';
import type { WithdrawalRes } from '$lib/api/core/data-contracts';
import { WID, WITHDRAWALS } from '$lib/api/pieces-mock/fixtures';

/* eslint-disable @typescript-eslint/no-explicit-any */
const m = vi.hoisted(() => ({
  claim: null as unknown as Mock<any[], any>,
  release: null as unknown as Mock<any[], any>,
  resolveLate: null as unknown as Mock<any[], any>,
  detail: null as unknown as Mock<any[], any>,
  losses: null as unknown as Mock<any[], any>,
  resolveLoss: null as unknown as Mock<any[], any>,
  toastInfo: null as unknown as Mock<any[], any>,
  toastError: null as unknown as Mock<any[], any>,
}));

// Under vitest's node conditions `svelte` resolves to its SSR runtime, where onMount is a no-op; the funding-losses
// page loads from onMount, so use the client lifecycle (the compiled component is client code).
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
vi.mock('svelte-sonner', () => ({
  toast: { info: (...a: unknown[]) => m.toastInfo(...a), error: (...a: unknown[]) => m.toastError(...a) },
}));
vi.mock('../../../../store', async () => {
  const { readable } = await import('svelte/store');
  return {
    api: readable({
      vWithdrawalLegClaimManualCreate: (...a: unknown[]) => m.claim(...a),
      vWithdrawalLegReleaseManualCreate: (...a: unknown[]) => m.release(...a),
      vWithdrawalLegResolveLateSettlementCreate: (...a: unknown[]) => m.resolveLate(...a),
      vWithdrawalDetail2: (...a: unknown[]) => m.detail(...a),
      vWithdrawalReconcileCreate: vi.fn(),
      vAdminFundingLossesList: (...a: unknown[]) => m.losses(...a),
      vAdminFundingLossesResolveCreate: (...a: unknown[]) => m.resolveLoss(...a),
    }),
  };
});

const { default: Withdrawal } = await import('./Withdrawal.svelte');
const { default: LegActions } = await import('./pieces/LegActions.svelte');
const { default: AdminWithdrawal } = await import('./pieces/AdminWithdrawal.svelte');
const { default: CustomerWithdrawalStatus } = await import('./CustomerWithdrawalStatus.svelte');
const { default: FundingLosses } = await import('../FundingLosses/FundingLosses.svelte');
const legs = await import('./pieces/legs');
type Comp = { $destroy(): void };
const mounted: Comp[] = [];
const mount = <P extends Record<string, unknown>>(C: new (o: { target: Element; props: P }) => Comp, props: P) => {
  const c = new C({ target: document.body, props });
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
const text = () => document.body.textContent ?? '';

beforeAll(async () => {
  await waitLocale('en');
});
afterEach(() => {
  while (mounted.length) mounted.pop()!.$destroy();
  document.body.innerHTML = '';
  sessionStorage.clear();
  m.toastInfo = vi.fn();
  m.toastError = vi.fn();
});

// --- legacy parked CARD withdrawal -------------------------------------------------------------------------------
const legacyCard = (status: string, refunds: { status: string; airwallexRefundId?: string | null }[]): WithdrawalRes =>
  ({
    principal: {
      id: 'c0ffee00-0000-4000-8000-000000000001',
      createAt: '2026-12-18T03:13:10Z',
      status: { status },
      record: { amount: 100, method: 'CardRefund', payNowNumber: null },
      complete: null,
      payout: null,
      payeeName: null,
      payoutReceipt: null,
      flow: 'Legacy',
      manualReason: null,
    },
    user: { id: 'u1', username: 'ann' },
    completer: null,
    wallet: {},
    refunds: refunds.map((r, i) => ({
      paymentIntentId: `int_${i}`,
      amount: 50,
      status: r.status,
      airwallexRefundId: r.airwallexRefundId ?? null,
      createdAt: '2026-12-18T03:13:10Z',
    })),
    legs: [],
  }) as unknown as WithdrawalRes;

describe('legacy parked CARD withdrawal: Reject only when it is provably safe (zinc #110)', () => {
  const rejectButton = () =>
    [...document.querySelectorAll('button')].find(b => b.textContent?.includes('Reject & refund'));

  it('offers Reject when every fragment is Failed or was never sent', () => {
    mount(Withdrawal as never, {
      withdrawal: legacyCard('RequireManualIntervention', [
        { status: 'Failed', airwallexRefundId: 'r1' },
        { status: 'Created' },
      ]),
      admin: true,
    });
    expect(rejectButton()).toBeTruthy();
    expect(q('reject-blocked-card')).toBeNull();
  });

  it.each([
    [
      'a Settled fragment',
      [
        { status: 'Settled', airwallexRefundId: 'r1' },
        { status: 'Failed', airwallexRefundId: 'r2' },
      ],
    ],
    ['a fragment that may still be live', [{ status: 'Created', airwallexRefundId: 'r1' }]],
  ])('hides Reject (and says why) with %s; manual completion stays offered', (_n, refunds) => {
    mount(Withdrawal as never, { withdrawal: legacyCard('RequireManualIntervention', refunds), admin: true });
    expect(rejectButton()).toBeUndefined();
    expect(q('reject-blocked-card')!.textContent).toContain('Reject is not offered');
    expect(text()).toContain('Mark paid');
  });
});

describe('legacy card Refresh status (reconcile) is offered while Processing only', () => {
  // a small "Refresh now" link-style fallback (the page also updates by itself while Processing)
  const refresh = () =>
    [...document.querySelectorAll('button')].find(b => b.getAttribute('data-testid') === 'reconcile-now');
  it.each(['Processing'])('%s', status => {
    mount(Withdrawal as never, {
      withdrawal: legacyCard(status, [{ status: 'Created', airwallexRefundId: 'r1' }]),
      admin: true,
    });
    expect(refresh()).toBeTruthy();
  });
  it.each(['Pending', 'RequireManualIntervention', 'Completed', 'Rejected'])('not %s', status => {
    mount(Withdrawal as never, { withdrawal: legacyCard(status, []), admin: true });
    expect(refresh()).toBeUndefined();
  });
  it('not for a customer', () => {
    mount(Withdrawal as never, { withdrawal: legacyCard('Processing', []), admin: false });
    expect(refresh()).toBeUndefined();
  });
});

// --- pieces: manual claim + late settlement ----------------------------------------------------------------------
function failedSingle(over: { claimed?: boolean; status?: string } = {}): WithdrawalRes {
  const w = WITHDRAWALS[WID.singleCard]();
  w.principal.status = { status: over.status ?? 'RequireManualIntervention' };
  w.principal.manualReason = over.claimed ? 'manual_resolution_claimed' : 'card_refund_return_stuck';
  const l = w.legs![0];
  l.status = 'Failed';
  l.definitivelyFailed = true;
  l.executable = false;
  l.manualClaimed = over.claimed ?? false;
  l.refund = {
    paymentIntentId: 'int_1',
    amount: 20,
    status: 'Failed',
    createdAt: '2026-12-18T03:20:00Z',
    gatewayStatus: 'FAILED',
  };
  return w;
}
function lateSettled(over: { status?: string; open?: boolean } = {}): WithdrawalRes {
  const w = WITHDRAWALS[WID.singleCard]();
  w.principal.status = { status: over.status ?? 'RequireManualIntervention' };
  w.principal.manualReason = 'late_settlement_after_return';
  const l = w.legs![0];
  l.status = 'ReturnedToWallet';
  l.definitivelyFailed = false;
  l.executable = false;
  l.lateSettledAt = '2026-12-20T03:20:00Z';
  l.lateSettlementOpen = over.open ?? true;
  l.refund = {
    paymentIntentId: 'int_1',
    amount: 20,
    status: 'Settled',
    createdAt: '2026-12-18T03:20:00Z',
    gatewayStatus: 'SETTLED',
  };
  return w;
}
const fn = (impl: () => Promise<unknown>) => vi.fn(impl) as unknown as Mock<any[], any>;
const ok = (data: unknown) => Promise.resolve({ ok: true, status: 200, data });
const fail = (status: number, body: unknown) => Promise.reject({ ok: false, status, error: body });
const prob = (code: string, status: number) => ({
  type: `https://zinc.test/problems/${code}`,
  title: code,
  status,
  detail: 'x',
});

describe('pieces: a failed single-source card leg is claimed before it is paid by hand (zinc #106)', () => {
  it('Claim opens a dialog that needs a reason, then sends it to claim-manual', async () => {
    const w = failedSingle();
    const claimed = failedSingle({ claimed: true });
    m.claim = fn(() => ok(claimed));
    m.detail = fn(() => ok(claimed));
    mount(LegActions as never, { withdrawal: w, leg: w.legs![0], viewerIsOwner: true });
    q('claim-trigger')!.click();
    await settle();
    const submit = q('claim-submit') as HTMLButtonElement;
    expect(submit.disabled).toBe(true);
    const note = q('claim-note') as HTMLTextAreaElement;
    note.value = '  paying by bank transfer  ';
    note.dispatchEvent(new Event('input', { bubbles: true }));
    await settle();
    expect(submit.disabled).toBe(false);
    submit.click();
    await settle();
    expect(m.claim).toHaveBeenCalledTimes(1);
    expect(m.claim.mock.calls[0].slice(0, 3)).toEqual([w.principal.id, w.legs![0].id, '1.0']);
    expect(m.claim.mock.calls[0][3]).toEqual({ note: 'paying by bank transfer' });
    expect(m.toastInfo).toHaveBeenCalled();
  });

  it('a server refusal (another admin holds it) is explained and nothing is locked', async () => {
    const w = failedSingle();
    m.claim = fn(() => fail(409, prob('manual_claim_held', 409)));
    m.detail = fn(() => ok(w));
    mount(LegActions as never, { withdrawal: w, leg: w.legs![0], viewerIsOwner: true });
    q('claim-trigger')!.click();
    await settle();
    const note = q('claim-note') as HTMLTextAreaElement;
    note.value = 'x';
    note.dispatchEvent(new Event('input', { bubbles: true }));
    await settle();
    (q('claim-submit') as HTMLButtonElement).click();
    await settle();
    expect(m.toastError).toHaveBeenCalledWith(
      'This leg is claimed by another admin. Only that admin can release it or mark it paid.',
    );
    expect(m.detail).not.toHaveBeenCalled();
  });

  it('once claimed, Mark paid is enabled and Release is offered', () => {
    const w = failedSingle({ claimed: true });
    mount(LegActions as never, { withdrawal: w, leg: w.legs![0], viewerIsOwner: true });
    expect((q('markpaid-trigger') as HTMLButtonElement).disabled).toBe(false);
    expect(q('release-claim')).not.toBeNull();
    expect(q('claim-trigger')).toBeNull();
  });

  it('Release asks first, then calls release-manual', async () => {
    const w = failedSingle({ claimed: true });
    const released = failedSingle();
    m.release = fn(() => ok(released));
    m.detail = fn(() => ok(released));
    vi.stubGlobal(
      'confirm',
      vi.fn(() => true),
    );
    mount(LegActions as never, { withdrawal: w, leg: w.legs![0] });
    q('release-claim')!.click();
    await settle();
    expect(m.release).toHaveBeenCalledTimes(1);
    expect(m.release.mock.calls[0].slice(0, 3)).toEqual([w.principal.id, w.legs![0].id, '1.0']);
    vi.unstubAllGlobals();
  });
});

describe('pieces: a refund that settled after its leg was returned (zinc #106 #14)', () => {
  it('the leg is valid, the withdrawal parks with the reason in words and the wallet freeze is shown', () => {
    const w = lateSettled();
    expect(legs.parsePiecesWithdrawal(w)).not.toBeNull();
    expect(legs.lateSettlementOpenLegs(w)).toHaveLength(1);
    expect(legs.manualReasonKey('late_settlement_after_return')).toBe(
      'withdrawals.pieces.manualReason.late_settlement_after_return',
    );
    expect(legs.manualReasonKey('something_new')).toBeNull();
    mount(AdminWithdrawal as never, { withdrawal: w });
    expect(q('pieces-frozen')!.textContent).toContain('frozen');
    expect(q('pieces-rmi')!.textContent).toContain('settled after its money went back to the wallet');
  });

  it('the customer sees no finance incident (no freeze, no late-settlement words)', () => {
    const w = lateSettled();
    mount(CustomerWithdrawalStatus as never, { withdrawal: w, currentUserId: w.user.id });
    expect(q('pieces-frozen')).toBeNull();
    expect(q('pieces-rmi')).toBeNull();
    expect(text()).not.toMatch(/late settlement|frozen|settled after/i);
  });

  it('the gate: resolve needs an OPEN late settlement and works on an ended withdrawal', () => {
    const open = lateSettled({ status: 'Rejected' });
    expect(legs.manualLegActionGate(open, open.legs![0].id, 'resolveLate', 'ready')).toEqual({
      allowed: true,
      reason: null,
    });
    const closed = lateSettled({ open: false });
    expect(legs.manualLegActionGate(closed, closed.legs![0].id, 'resolveLate', 'ready')).toEqual({
      allowed: false,
      reason: 'noLateSettlement',
    });
    expect(legs.manualLegActionGate(open, open.legs![0].id, 'resolveLate', 'submitting')).toEqual({
      allowed: false,
      reason: 'locked',
    });
    // claim / release / Mark paid never apply to a returned leg
    expect(legs.manualLegActionGate(lateSettled(), lateSettled().legs![0].id, 'claimManual', 'ready').allowed).toBe(
      false,
    );
  });

  it('Resolve needs a note, then calls resolve-late-settlement', async () => {
    const w = lateSettled();
    const resolved = lateSettled({ open: false });
    m.resolveLate = fn(() => ok(resolved));
    m.detail = fn(() => ok(resolved));
    mount(LegActions as never, { withdrawal: w, leg: w.legs![0] });
    expect(q('late-settlement-hint')).not.toBeNull();
    expect(q('markpaid-trigger')).toBeNull();
    q('resolve-late-trigger')!.click();
    await settle();
    const submit = q('resolve-late-submit') as HTMLButtonElement;
    expect(submit.disabled).toBe(true);
    const note = q('resolve-late-note') as HTMLTextAreaElement;
    note.value = 'recovered from the customer 2026-12-21';
    note.dispatchEvent(new Event('input', { bubbles: true }));
    await settle();
    submit.click();
    await settle();
    expect(m.resolveLate).toHaveBeenCalledTimes(1);
    expect(m.resolveLate.mock.calls[0][3]).toEqual({ note: 'recovered from the customer 2026-12-21' });
  });

  // zinc round 3: a retained refund that Airwallex lists nowhere: only the owner resolves past it, with the key retyped and a reason
  const KEY = '3f1c0b9e-0000-4000-8000-000000000001-1-1';
  const unknownLate = () => {
    const w = lateSettled();
    w.legs![0].unknownRefundRequestKey = KEY;
    w.legs![0].refund = { ...w.legs![0].refund!, status: 'Created', gatewayStatus: null };
    return w;
  };
  const typeInto = (id: string, value: string) => {
    const el = q(id) as HTMLInputElement | HTMLTextAreaElement;
    el.value = value;
    el.dispatchEvent(new Event('input', { bubbles: true }));
  };

  it('a plain admin is told only the owner can resolve an unknown refund and cannot send anything', async () => {
    const w = unknownLate();
    expect(legs.parsePiecesWithdrawal(w)).not.toBeNull();
    mount(LegActions as never, { withdrawal: w, leg: w.legs![0], viewerIsOwner: false });
    q('resolve-late-trigger')!.click();
    await settle();
    expect(q('unknown-refund-owner-only')!.textContent).toContain('Only an owner');
    expect(q('unknown-refund-typed-key')).toBeNull();
    typeInto('resolve-late-note', 'I looked at the dashboard, nothing there');
    await settle();
    expect((q('resolve-late-submit') as HTMLButtonElement).disabled).toBe(true);
  });

  it('the owner sees the red warning and the key, and Resolve opens only with the exact key and a reason of 10+', async () => {
    const w = unknownLate();
    const resolved = lateSettled({ open: false });
    m.resolveLate = fn(() => ok(resolved));
    m.detail = fn(() => ok(resolved));
    mount(LegActions as never, { withdrawal: w, leg: w.legs![0], viewerIsOwner: true });
    q('resolve-late-trigger')!.click();
    await settle();
    expect(q('unknown-refund-warning')!.textContent).toBe(
      'Only if you checked the Airwallex dashboard and there is no refund for this request.',
    );
    expect(q('unknown-refund-key')!.textContent).toContain(KEY);
    const submit = q('resolve-late-submit') as HTMLButtonElement;
    expect(submit.disabled).toBe(true);
    typeInto('resolve-late-note', 'checked the Airwallex dashboard, no refund for this key');
    await settle();
    expect(submit.disabled).toBe(true);
    typeInto('unknown-refund-typed-key', KEY.slice(0, -1));
    await settle();
    expect(submit.disabled).toBe(true);
    typeInto('unknown-refund-typed-key', '  ' + KEY + ' ');
    await settle();
    expect(submit.disabled).toBe(false);
    typeInto('resolve-late-note', 'short');
    await settle();
    expect(submit.disabled).toBe(true);
    typeInto('resolve-late-note', 'checked the Airwallex dashboard, no refund for this key');
    await settle();
    submit.click();
    await settle();
    expect(m.resolveLate).toHaveBeenCalledTimes(1);
    expect(m.resolveLate.mock.calls[0][3]).toEqual({
      note: 'checked the Airwallex dashboard, no refund for this key',
      overrideRequestKey: KEY,
    });
  });

  it('a part with no unknown refund resolves exactly as before: no key is sent and none is asked for', async () => {
    const w = lateSettled();
    m.resolveLate = fn(() => ok(lateSettled({ open: false })));
    m.detail = fn(() => ok(lateSettled({ open: false })));
    mount(LegActions as never, { withdrawal: w, leg: w.legs![0], viewerIsOwner: true });
    q('resolve-late-trigger')!.click();
    await settle();
    expect(q('unknown-refund-typed-key')).toBeNull();
    typeInto('resolve-late-note', 'recovered from the customer');
    await settle();
    (q('resolve-late-submit') as HTMLButtonElement).click();
    await settle();
    expect(m.resolveLate.mock.calls[0][3]).toEqual({ note: 'recovered from the customer' });
  });

  it('zinc refusals about an unknown refund are plain words in every language', async () => {
    const { ABUSE_PROBLEM_STATUS } = await import('./pieces/problem');
    for (const code of ['refund_outcome_unknown', 'override_key_mismatch', 'override_reason_required']) {
      expect((ABUSE_PROBLEM_STATUS as Record<string, number>)[code], code).toBeGreaterThan(0);
    }
    for (const lang of ['en', 'ms', 'zh']) {
      const cat = (await import(`../../../i18n/locales/${lang}.json`)).default as any;
      for (const code of ['refund_outcome_unknown', 'override_key_mismatch', 'override_reason_required'])
        expect(cat.withdrawals.pieces.problem[code], `${lang} ${code}`).toMatch(/\S{4,}/);
    }
  });
});

// --- funding losses page -----------------------------------------------------------------------------------------
const loss = (over: Record<string, unknown> = {}): Record<string, unknown> => ({
  id: '11111111-1111-4111-8111-111111111111',
  kind: 'refund',
  gatewayObjectId: 'rfd_1',
  paymentIntentId: 'int_1',
  paymentId: null,
  walletId: '22222222-2222-4222-8222-222222222222',
  amount: 40,
  currency: 'SGD',
  status: 'SUCCEEDED',
  lastEventName: 'refund.settled',
  firstSeenAt: '2026-12-19T01:00:00Z',
  lastSeenAt: '2026-12-19T01:00:00Z',
  freezes: true,
  active: true,
  resolvedAt: null,
  resolvedBy: null,
  resolutionNote: null,
  ...over,
});

describe('admin funding losses page (zinc #109)', () => {
  it('lists the losses, flags the freezing ones, and asks for unresolved only', async () => {
    m.losses = fn(() =>
      ok([
        loss(),
        loss({ id: '33333333-3333-4333-8333-333333333333', kind: 'dispute', active: false, freezes: false }),
      ]),
    );
    mount(FundingLosses as never, {});
    await settle();
    expect(m.losses).toHaveBeenCalledWith('1.0', { unresolvedOnly: true, limit: 200 }, { cache: 'no-store' });
    expect(q('funding-loss-11111111-1111-4111-8111-111111111111')!.textContent).toContain('Freezing withdrawals');
    expect(q('funding-losses-frozen')!.textContent).toContain('1 wallet loss');
    expect(text()).toContain('Dispute');
  });

  it('never shows a broken body as "no losses"', async () => {
    m.losses = fn(() => ok([{ id: 'x' }]));
    mount(FundingLosses as never, {});
    await settle();
    expect(q('funding-losses-failed')).not.toBeNull();
    expect(q('funding-losses-empty')).toBeNull();
  });

  it('a failed load is an error, not an empty list', async () => {
    m.losses = fn(() => fail(500, {}));
    mount(FundingLosses as never, {});
    await settle();
    expect(q('funding-losses-failed')).not.toBeNull();
    expect(q('funding-losses-empty')).toBeNull();
  });

  it('resolving needs a note, posts it, and reloads', async () => {
    m.losses = fn(() => ok([loss()]));
    m.resolveLoss = fn(() => ok(loss({ resolvedAt: '2026-12-19T02:00:00Z', active: false })));
    mount(FundingLosses as never, {});
    await settle();
    q('resolve-11111111-1111-4111-8111-111111111111')!.click();
    await settle();
    const submit = q('resolve-submit') as HTMLButtonElement;
    expect(submit.disabled).toBe(true);
    const note = q('resolve-note') as HTMLTextAreaElement;
    note.value = '   ';
    note.dispatchEvent(new Event('input', { bubbles: true }));
    await settle();
    expect(submit.disabled).toBe(true);
    note.value = 'debited by hand, ticket 123';
    note.dispatchEvent(new Event('input', { bubbles: true }));
    await settle();
    submit.click();
    await settle();
    expect(m.resolveLoss).toHaveBeenCalledTimes(1);
    expect(m.resolveLoss.mock.calls[0][0]).toBe('11111111-1111-4111-8111-111111111111');
    expect(m.resolveLoss.mock.calls[0][2]).toEqual({ note: 'debited by hand, ticket 123' });
    expect(m.losses).toHaveBeenCalledTimes(2);
    expect(m.toastInfo).toHaveBeenCalled();
  });
});

// --- #481: the separators b7805594 dropped -----------------------------------------------------------------------
/** the words a person reads in an element: the hidden sizing copy of an EventTime (its "reservation") is left out */
const readText = (el: Element): string => {
  const copy = el.cloneNode(true) as Element;
  copy.querySelectorAll('.reservation').forEach(r => r.remove());
  return (copy.textContent ?? '').trim();
};

describe('#481: a funding loss keeps its " · " between the event and its time (the text ran together)', () => {
  it('"Last event" reads: the event, a dot, the time; "First seen" has no separator to lose', async () => {
    m.losses = fn(() =>
      ok([
        loss(),
        loss({
          id: '33333333-3333-4333-8333-333333333333',
          kind: 'dispute',
          lastEventName: 'dispute.opened',
          lastSeenAt: '2026-12-20T16:30:00Z',
          firstSeenAt: '2026-12-18T22:05:00Z',
          active: false,
          freezes: false,
        }),
      ]),
    );
    mount(FundingLosses as never, {});
    await settle();
    const lastLines = (id: string) => [...q(`funding-loss-${id}`)!.querySelectorAll('div')].map(readText).slice(-2);
    expect(lastLines('11111111-1111-4111-8111-111111111111')).toEqual([
      'Last event: refund.settled · 19 Dec 2026, 9:00 am',
      'First seen: 19 Dec 2026, 9:00 am',
    ]);
    expect(lastLines('33333333-3333-4333-8333-333333333333')).toEqual([
      'Last event: dispute.opened · 21 Dec 2026, 12:30 am',
      'First seen: 19 Dec 2026, 6:05 am',
    ]);
  });
});
