// @vitest-environment jsdom
/**
 * Contract v2.0 on the admin side: Approve shows the source and the PayNow beneficiary the
 * customer typed (read-only), a card leg that went back to the wallet says so, and a
 * single-source withdrawal never offers "Switch to PayNow".
 */
import { describe, it, expect, beforeAll, afterEach, vi } from 'vitest';
import { tick } from 'svelte';
import { waitLocale } from 'svelte-i18n';
import type { WithdrawalRes } from '$lib/api/core/data-contracts';
import { WID, WITHDRAWALS } from '$lib/api/pieces-mock/fixtures';
import { TRANSACTION_TYPES } from '../../../../../routes/transactions/transaction_type';
import en from '$lib/i18n/locales/en.json';
import ms from '$lib/i18n/locales/ms.json';
import zh from '$lib/i18n/locales/zh.json';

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
      vWithdrawalDetail2: vi.fn(() => Promise.resolve({ ok: true, data: null })),
      vWithdrawalApproveCreate: vi.fn(() => Promise.resolve({ ok: true, data: null })),
      vWithdrawalLegSwitchToPaynowCreate: vi.fn(),
      vWithdrawalLegMarkPaidCreate: vi.fn(),
    }),
  };
});

const { default: ApprovePiecesWithdrawal } = await import('./ApprovePiecesWithdrawal.svelte');
const { default: LegCard } = await import('./LegCard.svelte');
const { default: LegActions } = await import('./LegActions.svelte');
const legs = await import('./legs');
const { default: AdminWithdrawal } = await import('./AdminWithdrawal.svelte');

type Comp = { $destroy(): void };
const mounted: Comp[] = [];
const mount = <P extends Record<string, unknown>>(C: new (o: { target: Element; props: P }) => Comp, props: P) => {
  const c = new C({ target: document.body, props });
  mounted.push(c);
  return c;
};

async function settle() {
  for (let i = 0; i < 5; i++) {
    await new Promise(r => setTimeout(r, 0));
    await tick();
  }
}

async function openApprove(w: WithdrawalRes) {
  mount(ApprovePiecesWithdrawal as never, { withdrawal: w });
  const trigger = [...document.querySelectorAll<HTMLButtonElement>('button')].find(
    b => b.textContent?.trim() === 'Auto approve (Airwallex)',
  );
  expect(trigger, 'approve trigger').toBeTruthy();
  expect(trigger!.disabled).toBe(false);
  trigger!.click();
  await settle();
}

beforeAll(async () => {
  await waitLocale('en');
});

afterEach(() => {
  while (mounted.length) mounted.pop()!.$destroy();
  document.body.innerHTML = '';
  sessionStorage.clear();
});

describe('admin Approve of a single-source withdrawal', () => {
  it('PayNow: shows the source and the name + phone from the withdrawal, read-only', async () => {
    await openApprove(WITHDRAWALS[WID.singlePayNow]());
    expect(document.querySelector('[data-testid="approve-source"]')!.textContent).toContain('By PayNow');
    const name = document.querySelector<HTMLInputElement>('[data-testid="approve-paynow-name"]')!;
    const phone = document.querySelector<HTMLInputElement>('[data-testid="approve-paynow-phone"]')!;
    expect(name.value).toBe('TAN AH KOW');
    expect(phone.value).toBe('+65-91234567');
    expect(name.readOnly).toBe(true);
    expect(phone.readOnly).toBe(true);
    expect(document.body.textContent).toContain('Full legal name (as registered with PayNow)');
    expect(document.body.textContent).toContain('use the PayNow details form on this withdrawal while it is Pending');
    // the beneficiary also travels with the approve request (unchanged A1 rule)
    expect(legs.expectedLegsFor(WITHDRAWALS[WID.singlePayNow]())[0].payNow).toEqual({
      fullName: 'TAN AH KOW',
      phone: '+65-91234567',
    });
  });

  it('card: shows the card it goes back to, and no PayNow fields', async () => {
    await openApprove(WITHDRAWALS[WID.singleCard]());
    expect(document.querySelector('[data-testid="approve-source"]')!.textContent).toContain('Back to Visa •••• 4242');
    expect(document.querySelector('[data-testid="approve-paynow-details"]')).toBeNull();
  });

  it('a card that can no longer be refunded is not offered a switch to PayNow', () => {
    const w = WITHDRAWALS[WID.singleRailChanged]();
    expect(legs.piecesApproveGate(w)).toEqual({ allowed: false, reason: 'railChangedSingle' });
    expect(legs.legActionGate(w, w.legs![0].id, 'switchToPayNow', 'ready')).toEqual({
      allowed: false,
      reason: 'singleSource',
    });
    mount(LegActions as never, { withdrawal: w, leg: w.legs![0] });
    expect(document.querySelector('[data-testid="switch-trigger"]')).toBeNull();
    expect(document.body.textContent).toContain('this withdrawal cannot switch to PayNow');
  });

  it('a v1 (mixed) withdrawal keeps its switch-to-PayNow action', () => {
    const w = WITHDRAWALS[WID.railChanged]();
    expect(legs.isSingleSource(w)).toBe(false);
    expect(legs.legActionGate(w, w.legs![0].id, 'switchToPayNow', 'ready').allowed).toBe(true);
    mount(LegActions as never, { withdrawal: w, leg: w.legs![0] });
    expect(document.querySelector('[data-testid="switch-trigger"]')).not.toBeNull();
  });
});

describe('a single-source card leg that definitively failed (not yet returned)', () => {
  /** Z8: Processing + card_refund_returning while Airwallex confirms; parked RMI + card_refund_return_stuck after 3 days */
  const failed = (
    status: 'Processing' | 'RequireManualIntervention' = 'RequireManualIntervention',
    manualReason: string | null = 'card_refund_return_stuck',
    claimed = false,
  ) => {
    const w = WITHDRAWALS[WID.singleCard]();
    w.principal.status = { status };
    w.principal.manualReason = manualReason;
    const l = w.legs![0];
    l.status = 'Failed';
    l.definitivelyFailed = true;
    l.executable = false;
    // zinc #106: an admin who will pay it by hand claims the leg first
    l.manualClaimed = claimed;
    l.refund = {
      paymentIntentId: 'int_sample_1',
      amount: 20,
      status: 'Failed',
      createdAt: '2026-12-18T03:20:00Z',
      gatewayStatus: 'FAILED',
    };
    return w;
  };

  it('while the money is returning (card_refund_returning) Mark paid is BLOCKED', () => {
    const w = failed('Processing', 'card_refund_returning');
    expect(legs.isReturningToWallet(w)).toBe(true);
    expect(legs.legActionGate(w, w.legs![0].id, 'markPaid', 'ready')).toEqual({ allowed: false, reason: 'returning' });
    mount(LegActions as never, { withdrawal: w, leg: w.legs![0] });
    const trigger = document.querySelector<HTMLButtonElement>('[data-testid="markpaid-trigger"]')!;
    expect(trigger.disabled).toBe(true);
    expect(document.querySelector('[data-testid="markpaid-returning"]')!.textContent).toContain(
      'locked while the money is being returned to the wallet',
    );
    expect(document.querySelector('[data-testid="switch-trigger"]')).toBeNull();
  });

  it('once parked (card_refund_return_stuck) and CLAIMED, Mark paid is allowed; the hint says Re-sync first', () => {
    const w = failed('RequireManualIntervention', 'card_refund_return_stuck', true);
    expect(legs.legActionGate(w, w.legs![0].id, 'markPaid', 'ready')).toEqual({ allowed: true, reason: null });
    // a CARD part marked paid is card money paid out as cash: owner only
    expect(legs.legActionGate(w, w.legs![0].id, 'markPaid', 'ready', false, false).reason).toBe('ownerOnly');
    mount(LegActions as never, { withdrawal: w, leg: w.legs![0], viewerIsOwner: true });
    const t = document.body.textContent ?? '';
    expect(t).toContain('press "Re-sync" to retry the return');
    expect(t).toContain('use "Mark paid" only if it was truly paid by hand');
    expect(document.querySelector<HTMLButtonElement>('[data-testid="markpaid-trigger"]')!.disabled).toBe(false);
    expect(document.querySelector('[data-testid="markpaid-returning"]')).toBeNull();
    expect(document.querySelector('[data-testid="switch-trigger"]')).toBeNull();
  });

  it('any other reason is not blocked by the returning rule (once claimed)', () => {
    const w = failed('RequireManualIntervention', 'payout_unknown', true);
    expect(legs.legActionGate(w, w.legs![0].id, 'markPaid', 'ready').allowed).toBe(true);
  });

  it('zinc #106: without a claim Mark paid is refused (manual_claim_required) and Claim is offered', () => {
    const w = failed('RequireManualIntervention', 'card_refund_return_stuck');
    expect(legs.legActionGate(w, w.legs![0].id, 'markPaid', 'ready')).toEqual({
      allowed: false,
      reason: 'claimRequired',
    });
    expect(legs.manualLegActionGate(w, w.legs![0].id, 'claimManual', 'ready')).toEqual({ allowed: true, reason: null });
    expect(legs.manualLegActionGate(w, w.legs![0].id, 'releaseManual', 'ready')).toEqual({
      allowed: false,
      reason: 'notClaimed',
    });
    mount(LegActions as never, { withdrawal: w, leg: w.legs![0], viewerIsOwner: true });
    expect(document.querySelector<HTMLButtonElement>('[data-testid="claim-trigger"]')!.disabled).toBe(false);
    expect(document.querySelector<HTMLButtonElement>('[data-testid="markpaid-trigger"]')!.disabled).toBe(true);
    expect(document.querySelector('[data-testid="claim-required"]')).not.toBeNull();
    expect(document.querySelector('[data-testid="release-claim"]')).toBeNull();
  });

  it('round 4: a plain admin sees Claim disabled with the owner-only note (claiming is owner only)', () => {
    const w = failed('RequireManualIntervention', 'card_refund_return_stuck');
    expect(legs.manualLegActionGate(w, w.legs![0].id, 'claimManual', 'ready', false, false).reason).toBe('ownerOnly');
    mount(LegActions as never, { withdrawal: w, leg: w.legs![0], viewerIsOwner: false });
    expect(document.querySelector<HTMLButtonElement>('[data-testid="claim-trigger"]')!.disabled).toBe(true);
    expect(document.querySelector('[data-testid="claim-owner-only"]')).not.toBeNull();
  });

  it('zinc #106: a claimed leg offers Release (not Claim) and says who claimed it', () => {
    const w = failed('RequireManualIntervention', 'manual_resolution_claimed', true);
    w.legs![0].manualClaimedBy = 'admin-1';
    w.legs![0].manualClaimNote = 'paying by bank transfer';
    expect(legs.manualLegActionGate(w, w.legs![0].id, 'claimManual', 'ready')).toEqual({
      allowed: false,
      reason: 'notClaimable',
    });
    expect(legs.manualLegActionGate(w, w.legs![0].id, 'releaseManual', 'ready')).toEqual({
      allowed: true,
      reason: null,
    });
    mount(LegActions as never, { withdrawal: w, leg: w.legs![0] });
    expect(document.querySelector('[data-testid="claim-trigger"]')).toBeNull();
    expect(document.querySelector('[data-testid="release-claim"]')).not.toBeNull();
    expect(document.querySelector('[data-testid="claimed-by"]')!.textContent).toContain('admin-1');
    expect(document.querySelector('[data-testid="claimed-by"]')!.textContent).toContain('paying by bank transfer');
  });

  it('detail page: an info note while returning (admin wording; the customer wording lives in status-render.test.ts)', () => {
    mount(AdminWithdrawal as never, { withdrawal: failed('Processing', 'card_refund_returning') });
    expect(document.querySelector('[data-testid="pieces-returning"]')!.textContent).toContain(
      'Card refund failed; the money returns to the wallet once Airwallex confirms the failure (retried every 6 hours).',
    );
  });

  it('detail page: a parked return explains card_refund_return_stuck to the admin', () => {
    mount(AdminWithdrawal as never, {
      withdrawal: failed('RequireManualIntervention', 'card_refund_return_stuck'),
    });
    expect(document.querySelector('[data-testid="pieces-returning"]')).toBeNull();
    expect(document.querySelector('[data-testid="pieces-return-stuck"]')!.textContent).toContain(
      'Airwallex has not confirmed the failure for 3 days. Press Re-sync to retry the return, or Mark paid only if it was paid by hand.',
    );
  });
});

describe('WithdrawReturned transaction type', () => {
  it("is listed with zinc's enum name and translated in every locale", () => {
    expect(TRANSACTION_TYPES.WithdrawReturned).toEqual({ value: 'WithdrawReturned', label: 'Withdraw Returned' });
    for (const cat of [en, ms, zh]) expect(cat.status.transactionType.WithdrawReturned).toBeTruthy();
  });
});

describe('ReturnedToWallet', () => {
  const w = () => WITHDRAWALS[WID.singleReturned]();
  const returned = () => w().legs!.find(l => l.status === 'ReturnedToWallet')!;

  it('is a valid, retired leg: never executable, never mark-paid, never switched', () => {
    expect(legs.parsePiecesWithdrawal(w())).not.toBeNull();
    expect(legs.isExecutableLeg(returned())).toBe(false);
    expect(legs.legActionGate(w(), returned().id, 'markPaid', 'ready').allowed).toBe(false);
    expect(legs.legActionGate(w(), returned().id, 'switchToPayNow', 'ready').allowed).toBe(false);
  });

  it('record.amount may keep or drop the returned gross (the contract does not say): both read as valid', () => {
    const dropped = w();
    dropped.principal.record.amount = 20;
    expect(legs.parsePiecesWithdrawal(dropped)).not.toBeNull();
    const wrong = w();
    wrong.principal.record.amount = 25;
    expect(legs.parsePiecesWithdrawal(wrong)).toBeNull();
  });

  it('admin sees "Card refund failed: money returned to the customer\'s wallet"; no repair actions', () => {
    mount(LegCard as never, { withdrawal: w(), leg: returned(), admin: true });
    expect(document.querySelector('[data-testid="leg-returned"]')!.textContent).toContain(
      "Card refund failed: money returned to the customer's wallet",
    );
    expect(document.body.textContent).toContain('Returned to wallet');
    document.body.innerHTML = '';
    mount(LegActions as never, { withdrawal: w(), leg: returned() });
    expect(document.querySelector(`[data-testid="leg-actions-${returned().id}"]`)).toBeNull();
  });

  it('the customer is told the money is back in their wallet', () => {
    mount(LegCard as never, { withdrawal: w(), leg: returned(), admin: false });
    expect(document.querySelector('[data-testid="leg-returned"]')!.textContent).toContain(
      'this money is back in your wallet',
    );
    expect(document.body.textContent).not.toContain('ADMIN-ONLY');
  });
});

// #481: b7805594 dropped the " · " between the source and the date of a slice line. Read in the CLIENT build (mounted):
// a server-side render puts a space of its own in front of a component, so it cannot show a lost one.
describe('#481: the slice line of the leg card (client build)', () => {
  it('reads "amount · source · date", with both separators', () => {
    const w = WITHDRAWALS[WID.mixed]();
    const card = w.legs!.find(l => l.rail === 'Card')!;
    expect(card.slices).toEqual([expect.objectContaining({ amount: 20, source: 'Card' })]);
    for (const admin of [true, false]) {
      document.body.innerHTML = '';
      mount(LegCard as never, { withdrawal: w, leg: card, admin });
      const line = document.querySelector('details > ul > li');
      expect(line, 'a slice line').not.toBeNull();
      const copy = line!.cloneNode(true) as Element;
      copy.querySelectorAll('.reservation').forEach(r => r.remove()); // EventTime's hidden sizing copy
      // nothing is added or repaired here: the words and the separators exactly as the client build put them on screen
      expect((copy.textContent ?? '').trim()).toBe('S$20.00 · Card · 1 Oct 2026');
    }
  });
});
