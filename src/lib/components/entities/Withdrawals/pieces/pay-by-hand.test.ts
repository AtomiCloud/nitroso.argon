import { describe, expect, it } from 'vitest';
import type { WithdrawalLegRes, WithdrawalRes } from '$lib/api/core/data-contracts';
import {
  CASH_OUT_NOTE_MIN,
  actionCardOffer,
  choicesFor,
  dialogParts,
  emptyForm,
  formErrors,
  formFields,
  isStuck,
  legHandPayState,
  showOnLeg,
  viaLabelKey,
  type PartForm,
} from './pay-by-hand';
import { legView, legReceiptUrl } from './legs';
import { piecesLines } from '../list-card';
import { buildStatusView } from '../status-view';

const NOW = new Date('2026-12-22T12:00:00Z');
const hoursAgo = (h: number) => new Date(NOW.getTime() - h * 3_600_000).toISOString();

const leg = (over: Partial<WithdrawalLegRes> = {}): WithdrawalLegRes =>
  ({
    id: 'leg-pn',
    rail: 'PayNow',
    status: 'Pending',
    absorbedByFee: false,
    gross: 30,
    fee: 0.5,
    net: 29.5,
    verified: true,
    slices: [],
    definitivelyFailed: false,
    postSettlementFailure: false,
    executable: true,
    payNow: { fullName: 'Test Payee', phone: '+65 9123 4567' },
    ...over,
  }) as WithdrawalLegRes;
const card = (over: Partial<WithdrawalLegRes> = {}) =>
  leg({
    id: 'leg-card',
    rail: 'Card',
    net: 49,
    gross: 50,
    fee: 1,
    card: { brand: 'visa', last4: '4242' },
    payNow: null,
    ...over,
  });

const wd = (legs: WithdrawalLegRes[], status = 'Pending', principal: Record<string, unknown> = {}): WithdrawalRes =>
  ({
    principal: {
      id: 'w-1',
      createAt: hoursAgo(3),
      status: { status },
      flow: 'Pieces',
      record: { amount: 80, method: 'Pieces' },
      ...principal,
    },
    user: { id: 'u-1', username: 'someone' },
    wallet: { id: 'wl-1', usable: 0, withdrawReserve: 80, bookingReserve: 0 },
    refunds: [],
    legs,
  }) as unknown as WithdrawalRes;

describe('legHandPayState', () => {
  it('offers an untouched part of a Pending withdrawal', () => {
    expect(legHandPayState(wd([leg(), card()]), leg(), NOW)).toEqual({ kind: 'ready' });
  });
  it('keeps the part visible but disabled once Approve touched another part', () => {
    const w = wd([leg({ status: 'Processing' }), card()]);
    expect(legHandPayState(w, card(), NOW)).toEqual({ kind: 'disabled', reason: 'approveStarted' });
  });
  it('is disabled (not hidden) on a withdrawal that is not Pending', () => {
    expect(legHandPayState(wd([leg()], 'Processing'), leg(), NOW)).toEqual({ kind: 'disabled', reason: 'notPending' });
  });
  it('hides parts with nothing to pay and every part of an ended withdrawal', () => {
    expect(legHandPayState(wd([leg({ status: 'Completed' })]), leg({ status: 'Completed' }), NOW).kind).toBe('hidden');
    expect(
      legHandPayState(wd([leg({ status: 'ReturnedToWallet' })]), leg({ status: 'ReturnedToWallet' }), NOW).kind,
    ).toBe('hidden');
    expect(legHandPayState(wd([leg()], 'Rejected'), leg(), NOW).kind).toBe('hidden');
  });
  it('offers a definitively failed part, and says why when it is not proven', () => {
    const failed = leg({ status: 'Failed', definitivelyFailed: true });
    expect(legHandPayState(wd([failed], 'Processing'), failed, NOW)).toEqual({ kind: 'ready' });
    const unproven = leg({ status: 'Failed', definitivelyFailed: false });
    expect(legHandPayState(wd([unproven], 'Processing'), unproven, NOW)).toEqual({
      kind: 'disabled',
      reason: 'notProven',
    });
  });
  it('a failed single-source card part is offered without a claim: the hold replaces it', () => {
    const failed = card({ status: 'Failed', definitivelyFailed: true });
    const w = wd([failed], 'Processing', { source: { key: 'card:1' } });
    expect(legHandPayState(w, failed, NOW)).toEqual({ kind: 'ready' });
  });
  it('freezes on an open late settlement and on a post-settlement failure', () => {
    const late = card({ status: 'Failed', definitivelyFailed: true, lateSettlementOpen: true });
    expect(legHandPayState(wd([late], 'Processing'), late, NOW)).toEqual({ kind: 'disabled', reason: 'frozen' });
    const post = leg({ status: 'Failed', postSettlementFailure: true });
    expect(legHandPayState(wd([post], 'Processing'), post, NOW)).toEqual({ kind: 'disabled', reason: 'finance' });
  });
  it('a Processing part is offered only from the time zinc names (a day after it was sent)', () => {
    const fresh = card({ status: 'Processing', handPayableFrom: hoursAgo(-22) });
    const old = card({ status: 'Processing', handPayableFrom: hoursAgo(1) });
    expect(isStuck(fresh, NOW)).toBe(false);
    expect(isStuck(old, NOW)).toBe(true);
    expect(legHandPayState(wd([fresh], 'Processing'), fresh, NOW).kind).toBe('hidden');
    expect(legHandPayState(wd([old], 'Processing'), old, NOW)).toEqual({ kind: 'ready' });
  });
  it('a just-sent Processing PayNow part is never offered, and one with no time from zinc is not either', () => {
    const justSent = leg({ status: 'Processing', handPayableFrom: hoursAgo(-23) });
    const unknown = leg({ status: 'Processing' });
    expect(legHandPayState(wd([justSent], 'Processing'), justSent, NOW).kind).toBe('hidden');
    expect(legHandPayState(wd([unknown], 'Processing'), unknown, NOW).kind).toBe('hidden');
    const later = leg({ status: 'Processing', handPayableFrom: hoursAgo(2) });
    expect(legHandPayState(wd([later], 'Processing'), later, NOW)).toEqual({ kind: 'ready' });
  });
  it('a held part is "holding" for the admin who holds it, "held by another" for everyone else (an owner may release)', () => {
    const held = leg({ handHeld: true, handHeldBy: 'admin-1', handHeldAt: hoursAgo(1) });
    const w = wd([held, card()]);
    expect(legHandPayState(w, held, NOW, { id: 'admin-1', owner: false })).toEqual({ kind: 'holding' });
    expect(legHandPayState(w, held, NOW, { id: 'admin-2', owner: false })).toEqual({
      kind: 'heldByOther',
      by: 'admin-1',
      canRelease: false,
    });
    expect(legHandPayState(w, held, NOW, { id: 'admin-2', owner: true })).toEqual({
      kind: 'heldByOther',
      by: 'admin-1',
      canRelease: true,
    });
    // the other, untouched part can still be started
    expect(legHandPayState(w, card(), NOW)).toEqual({ kind: 'ready' });
  });
  it('is never offered on the old flow', () => {
    const w = wd([leg()], 'Pending', { flow: 'Legacy' });
    expect(legHandPayState(w, leg(), NOW).kind).toBe('hidden');
  });
});

describe('the Action card button', () => {
  it('is always shown on a Pending withdrawal: enabled when a part is ready', () => {
    expect(actionCardOffer(wd([leg(), card()]), NOW)).toEqual({ show: true, enabled: true, reason: null });
  });
  it('stays visible but disabled, with the reason, when Approve has started', () => {
    const o = actionCardOffer(wd([card(), leg({ id: 'leg-x', status: 'Failed', definitivelyFailed: false })]), NOW);
    expect(o.show && !o.enabled).toBe(true);
    expect(o.reason).toBe('approveStarted');
  });
  it('is not shown on an ended withdrawal or the old flow', () => {
    expect(actionCardOffer(wd([leg({ status: 'Completed' })], 'Completed'), NOW).show).toBe(false);
    expect(actionCardOffer(wd([leg()], 'Pending', { flow: 'Legacy' }), NOW).show).toBe(false);
  });
  it('shows on a Processing withdrawal only while a part waits', () => {
    expect(
      actionCardOffer(wd([leg({ status: 'Processing', handPayableFrom: hoursAgo(2) })], 'Processing'), NOW).enabled,
    ).toBe(true);
    expect(actionCardOffer(wd([leg({ status: 'Completed' })], 'Processing'), NOW).show).toBe(false);
  });
  it('stays live for the admin who holds a part (to upload the receipt) and for an owner who may release another admin hold', () => {
    const held = leg({ handHeld: true, handHeldBy: 'admin-1' });
    const w = wd([held, card({ status: 'Completed', handPaidVia: 'card_manual_refund' })]);
    expect(actionCardOffer(w, NOW, { id: 'admin-1', owner: false })).toEqual({
      show: true,
      enabled: true,
      reason: null,
    });
    const other = actionCardOffer(w, NOW, { id: 'admin-2', owner: false });
    expect([other.enabled, other.reason]).toEqual([false, 'heldOther']);
    expect(actionCardOffer(w, NOW, { id: 'admin-2', owner: true }).enabled).toBe(true);
  });
  it('shows plain "paid" for a part Airwallex paid and "by hand" only for one an admin paid', () => {
    const w = wd(
      [leg({ status: 'Completed' }), card({ status: 'Completed', handPaidVia: 'card_manual_refund' })],
      'Processing',
    );
    expect(dialogParts(w, NOW).map(p => p.state)).toEqual([
      { kind: 'done', hand: false },
      { kind: 'done', hand: true },
    ]);
  });
  it('lists paid parts as done so progress shows, and the small button sits on failed / stuck parts only', () => {
    const w = wd([leg({ status: 'Completed', handPaidVia: 'paynow' }), card()]);
    expect(dialogParts(w, NOW).map(p => [p.leg.id, p.state.kind])).toEqual([
      ['leg-pn', 'done'],
      ['leg-card', 'ready'],
    ]);
    const failed = leg({ status: 'Failed', definitivelyFailed: true });
    expect(showOnLeg(wd([failed], 'Processing'), failed, NOW)).toBe(true);
    expect(showOnLeg(wd([leg()]), leg(), NOW)).toBe(false);
    const held = leg({ handHeld: true, handHeldBy: 'admin-1' });
    expect(showOnLeg(wd([held]), held, NOW, { id: 'admin-1', owner: false })).toBe(true);
  });
});

describe('choices and the form', () => {
  it('a PayNow part: PayNow or bank', () => {
    expect(choicesFor(leg(), false).map(c => c.via)).toEqual(['paynow', 'bank']);
  });
  it('a card part: the same-card refund for any admin; cash out only for the owner', () => {
    expect(choicesFor(card(), false)).toEqual([{ via: 'card_manual_refund', cashOut: false }]);
    expect(choicesFor(card(), true).map(c => [c.via, c.cashOut])).toEqual([
      ['card_manual_refund', false],
      ['paynow', true],
      ['bank', true],
    ]);
  });
  const file = new File(['x'], 'r.png', { type: 'image/png' });
  const f = (over: Partial<PartForm>): PartForm => ({ ...emptyForm(card()), file, ...over });
  it('needs the receipt, and a refund id for a card refund', () => {
    expect(formErrors(leg(), { ...emptyForm(leg()) }, false)).toEqual(['file']);
    expect(formErrors(leg(), { ...emptyForm(leg()), file }, false)).toEqual([]);
    expect(formErrors(card(), f({ refundId: ' ' }), false)).toEqual(['refundId']);
    expect(formErrors(card(), f({ refundId: 'rfd_1' }), false)).toEqual([]);
  });
  it('card cash-out: owner only, with the tick and a note of 10+ characters', () => {
    expect(formErrors(card(), f({ via: 'paynow' }), false)).toEqual(['ownerOnly']);
    expect(formErrors(card(), f({ via: 'paynow' }), true)).toEqual(['ack', 'noteShort']);
    expect(
      formErrors(card(), f({ via: 'paynow', acknowledge: true, note: 'x'.repeat(CASH_OUT_NOTE_MIN - 1) }), true),
    ).toEqual(['noteShort']);
    expect(
      formErrors(card(), f({ via: 'bank', acknowledge: true, note: 'x'.repeat(CASH_OUT_NOTE_MIN) }), true),
    ).toEqual([]);
  });
  it('a PayNow part never needs the tick; a note over 500 characters is refused', () => {
    expect(formErrors(leg(), { ...emptyForm(leg()), file, note: 'y'.repeat(501) }, false)).toEqual(['noteLong']);
  });
  it('sends trimmed text; the tick only travels with a cash-out; a card refund sends the refund id', () => {
    expect(formFields(card(), f({ refundId: ' rfd_9 ', note: ' ok ', acknowledge: true }), true)).toEqual({
      paidVia: 'card_manual_refund',
      note: 'ok',
      acknowledgeCardCashOut: false,
      refundId: 'rfd_9',
    });
    expect(formFields(card(), f({ via: 'paynow', acknowledge: true, note: 'owner pays it out' }), true)).toEqual({
      paidVia: 'paynow',
      note: 'owner pays it out',
      acknowledgeCardCashOut: true,
    });
  });
  it('labels each way of paying', () => {
    expect(viaLabelKey('bank')).toBe('withdrawals.payByHand.via.bank');
    expect(viaLabelKey('weird')).toBeNull();
  });
});

describe('after a part is paid by hand', () => {
  const paid = leg({
    status: 'Completed',
    handPaidVia: 'paynow',
    handPaidBy: 'admin-1',
    completedAt: hoursAgo(1),
    receipt: { key: 'k', url: 'https://r/x.png' },
  });
  it('the leg says Paid by hand, with who (admin views only) and when', () => {
    const v = legView(paid, { admin: true });
    expect(v.statusKey).toBe('withdrawals.pieces.legStatus.PaidByHand');
    expect(v.handPaid).toBe(true);
    expect([v.handPaidVia, v.handPaidBy]).toEqual(['paynow', 'admin-1']);
  });
  it('a Completed leg without the marker is still plain Completed', () => {
    const v = legView(leg({ status: 'Completed' }), { admin: true });
    expect(v.statusKey).toBe('withdrawals.pieces.legStatus.Completed');
    expect(v.handPaid).toBe(false);
  });
  it('the receipt link works for a hand-paid card part too', () => {
    const c = card({
      status: 'Completed',
      handPaidVia: 'card_manual_refund',
      receipt: { key: 'k', url: 'https://r/c.png' },
    });
    expect(legReceiptUrl(wd([c]), c)).toBe('https://r/c.png');
    expect(
      legReceiptUrl(
        wd([card({ status: 'Completed' })]),
        card({ status: 'Completed', receipt: { key: 'k', url: 'https://r/z.png' } }),
      ),
    ).toBeNull();
  });
  it('the admin list card line carries the badge facts', () => {
    const lines = piecesLines(wd([paid, card()]));
    expect(lines[0]).toMatchObject({ handPaidVia: 'paynow', handPaidBy: 'admin-1', handPaidAt: paid.completedAt });
    expect(lines[1]).toMatchObject({ handPaidVia: null, handPaidBy: null, handPaidAt: null });
  });
  it('customers never see who holds a part', () => {
    const held = leg({ handHeld: true, handHeldBy: 'admin-1', handHeldAt: hoursAgo(1) });
    expect(legView(held, { admin: false })).toMatchObject({ handHeld: false, handHeldBy: null, handHeldAt: null });
    expect(legView(held, { admin: true })).toMatchObject({ handHeld: true, handHeldBy: 'admin-1' });
  });
  it('the customer sees the uploaded receipt picture, not a PDF link', () => {
    const v = buildStatusView(wd([paid], 'Completed'));
    expect(v.handPaid).toEqual([{ id: 'leg-pn', url: 'https://r/x.png' }]);
    expect(v.receipts).toEqual([]);
  });
});
