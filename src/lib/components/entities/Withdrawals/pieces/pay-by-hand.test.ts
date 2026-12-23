import { describe, expect, it } from 'vitest';
import type { WithdrawalLegRes, WithdrawalRes } from '$lib/api/core/data-contracts';
import {
  CASH_OUT_NOTE_MIN,
  actionCardOffer,
  cardMoneyHeld,
  choicesFor,
  dialogParts,
  emptyForm as blankForm,
  heldBlocksActions,
  partsProgress,
  formErrors,
  formFields,
  isCashOutVia,
  isHeldStale,
  isStuck,
  legHandPayState,
  needsOwner,
  showOnLeg,
  startErrors,
  startFields,
  summariseHolds,
  viaLabelKey,
  type PartForm,
} from './pay-by-hand';
import { legActionGate, legView, legReceiptUrl, manualLegActionGate, cardMoneyOnPayNow } from './legs';
import { piecesLines } from '../list-card';
import { buildStatusView } from '../status-view';
import { PROBLEM_STATUS } from './problem';
import { WID, WITHDRAWALS } from '$lib/api/pieces-mock/fixtures';
import en from '$lib/i18n/locales/en.json';
import ms from '$lib/i18n/locales/ms.json';
import zh from '$lib/i18n/locales/zh.json';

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

// the way of paying used to default; zinc round 4 wants it chosen before Start, so a test that wants the old default says so
const defaultForm = (leg: Parameters<typeof blankForm>[0]): PartForm => ({
  ...blankForm(leg),
  via: leg?.rail === 'PayNow' ? 'paynow' : 'card_manual_refund',
});

describe('legHandPayState', () => {
  it('offers an untouched part of a Pending withdrawal', () => {
    expect(legHandPayState(wd([leg(), card()]), leg(), NOW)).toEqual({ kind: 'ready' });
  });
  it('an untouched part stays payable whatever its siblings did (zinc guards it by its own row)', () => {
    const w = wd([leg({ status: 'Processing' }), card()]);
    expect(legHandPayState(w, card(), NOW)).toEqual({ kind: 'ready' });
    expect(legHandPayState(wd([leg({ status: 'Completed' }), card()], 'Processing'), card(), NOW)).toEqual({
      kind: 'ready',
    });
  });
  it('a part Approve touched itself (a transfer or refund exists) is disabled with the reason', () => {
    const sent = leg({ payout: { gatewayStatus: 'FAILED' } as never });
    expect(legHandPayState(wd([sent, card()]), sent, NOW)).toEqual({ kind: 'disabled', reason: 'approveStarted' });
  });
  it('is offered on a Processing or parked withdrawal too (an untouched part is still waiting)', () => {
    expect(legHandPayState(wd([leg()], 'Processing'), leg(), NOW)).toEqual({ kind: 'ready' });
    expect(legHandPayState(wd([leg()], 'RequireManualIntervention'), leg(), NOW)).toEqual({ kind: 'ready' });
  });
  it('is off while the server switch is off, and says so', () => {
    const off = { id: 'a', owner: true, switchedOn: false };
    expect(legHandPayState(wd([leg()]), leg(), NOW, off)).toEqual({ kind: 'disabled', reason: 'switchedOff' });
    expect(actionCardOffer(wd([leg()]), NOW, off)).toEqual({ show: true, enabled: false, reason: 'switchedOff' });
    expect(legHandPayState(wd([leg()]), leg(), NOW, { id: 'a', owner: true, switchedOn: true })).toEqual({
      kind: 'ready',
    });
  });
  it('a PayNow part funded by card money Approve refuses is for owners only', () => {
    const cashed = leg({ railChanged: true });
    expect(legHandPayState(wd([cashed]), cashed, NOW, { id: 'a', owner: false })).toEqual({
      kind: 'disabled',
      reason: 'ownerOnly',
    });
    expect(legHandPayState(wd([cashed]), cashed, NOW, { id: 'a', owner: true })).toEqual({ kind: 'ready' });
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
    const o = actionCardOffer(wd([leg({ payout: { gatewayStatus: 'FAILED' } as never })]), NOW);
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
  const f = (over: Partial<PartForm>): PartForm => ({ ...defaultForm(card()), file, ...over });
  it('needs the receipt, and a refund id for a card refund', () => {
    expect(formErrors(leg(), { ...defaultForm(leg()) }, false)).toEqual(['file']);
    expect(formErrors(leg(), { ...defaultForm(leg()), file }, false)).toEqual([]);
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
    expect(formErrors(leg(), { ...defaultForm(leg()), file, note: 'y'.repeat(501) }, false)).toEqual(['noteLong']);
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

describe('round 3: cash-out of card money, holds on screen', () => {
  const owner = { id: 'o', owner: true };
  it('a PayNow part with card money Approve refuses offers only a cash-out, to an owner, with the tick and a reason', () => {
    const cashed = leg({ railChanged: true });
    expect(choicesFor(cashed, false)).toEqual([]);
    expect(choicesFor(cashed, true).map(c => [c.via, c.cashOut])).toEqual([
      ['paynow', true],
      ['bank', true],
    ]);
    const file = new File(['x'], 'r.png', { type: 'image/png' });
    expect(formErrors(cashed, { ...defaultForm(cashed), file }, false)).toEqual(['ownerOnly']);
    expect(formErrors(cashed, { ...defaultForm(cashed), file }, true)).toEqual(['ack', 'noteShort']);
    expect(
      formErrors(
        cashed,
        { ...defaultForm(cashed), file, acknowledge: true, note: 'x'.repeat(CASH_OUT_NOTE_MIN) },
        true,
      ),
    ).toEqual([]);
    expect(
      formFields(cashed, { ...defaultForm(cashed), file, acknowledge: true, note: 'owner pays it out' }, true)
        .acknowledgeCardCashOut,
    ).toBe(true);
    expect(isCashOutVia(cashed, 'paynow')).toBe(true);
    expect(isCashOutVia(leg(), 'paynow')).toBe(false);
    expect(isCashOutVia(card(), 'card_manual_refund')).toBe(false);
    expect(isCashOutVia(card(), 'bank')).toBe(true);
  });
  it('a hold older than a day is flagged; the list counts holds and the old ones', () => {
    const fresh = card({ handHeld: true, handHeldBy: 'a', handHeldAt: hoursAgo(2) });
    const old = card({ handHeld: true, handHeldBy: 'a', handHeldAt: hoursAgo(30) });
    expect(isHeldStale(fresh, NOW)).toBe(false);
    expect(isHeldStale(old, NOW)).toBe(true);
    expect(isHeldStale(card(), NOW)).toBe(false);
    expect(summariseHolds([wd([fresh]), wd([old, leg()]), wd([leg()]), null, undefined], NOW)).toEqual({
      held: 2,
      stale: 1,
    });
  });
  it('the admin list card line carries a hold (who, since) and nothing for a plain part', () => {
    const held = card({ handHeld: true, handHeldBy: 'admin-1', handHeldAt: hoursAgo(3) });
    const lines = piecesLines(wd([held, leg()]));
    expect(lines[0]).toMatchObject({
      handHeld: true,
      handHeldBy: 'admin-1',
      handHeldAt: held.handHeldAt,
      handPaidVia: null,
    });
    expect(lines[1]).toMatchObject({ handHeld: false, handHeldBy: null, handHeldAt: null });
  });
  it('mark paid is not offered on a held part, and a card part is owner only', () => {
    const failed = WITHDRAWALS[WID.cardFailed]();
    const id = failed.legs!.find(l => l.rail === 'Card')!.id;
    expect(legActionGate(failed, id, 'markPaid', 'ready', false, true)).toEqual({ allowed: true, reason: null });
    expect(legActionGate(failed, id, 'markPaid', 'ready', false, false).reason).toBe('ownerOnly');
    const held = WITHDRAWALS[WID.cardFailed]();
    Object.assign(held.legs!.find(l => l.rail === 'Card')!, {
      handHeld: true,
      handHeldBy: 'a',
      handHeldAt: hoursAgo(1),
    });
    expect(legActionGate(held, id, 'markPaid', 'ready', false, true).reason).toBe('held');
    expect(legActionGate(held, id, 'switchToPayNow', 'ready', false, true).reason).toBe('held');
  });
  it('owners are not asked for anything extra on a plain PayNow part', () => {
    expect(legHandPayState(wd([leg()]), leg(), NOW, owner)).toEqual({ kind: 'ready' });
  });
});

describe('round 4: strict owner rule, the switch only gates Start', () => {
  const holder = { id: 'admin-1', owner: false, switchedOn: false };
  const held = (over: Partial<WithdrawalLegRes> = {}) =>
    leg({ handHeld: true, handHeldBy: 'admin-1', handHeldAt: hoursAgo(1), ...over });

  it('AT1: with the switch off a holder keeps the upload form and Release (held is checked before switched off)', () => {
    const w = wd([held()]);
    expect(legHandPayState(w, held(), NOW, holder)).toEqual({ kind: 'holding' });
    expect(actionCardOffer(w, NOW, holder)).toEqual({ show: true, enabled: true, reason: null });
  });
  it("AT1: with the switch off an owner still releases another admin's hold, a plain admin sees it held", () => {
    const w = wd([held({ handHeldBy: 'admin-2' })]);
    const other = held({ handHeldBy: 'admin-2' });
    expect(legHandPayState(w, other, NOW, { id: 'owner-1', owner: true, switchedOn: false })).toMatchObject({
      kind: 'heldByOther',
      canRelease: true,
    });
    expect(actionCardOffer(w, NOW, { id: 'owner-1', owner: true, switchedOn: false }).enabled).toBe(true);
    expect(actionCardOffer(w, NOW, { id: 'admin-3', owner: false, switchedOn: false }).enabled).toBe(false);
  });
  it('with the switch off a free part is still disabled (only Start obeys the switch)', () => {
    expect(legHandPayState(wd([leg()]), leg(), NOW, holder)).toEqual({ kind: 'disabled', reason: 'switchedOff' });
    expect(actionCardOffer(wd([leg()]), NOW, holder)).toEqual({ show: true, enabled: false, reason: 'switchedOff' });
  });
  it('a PayNow part funded by ANY card slice is card money: owner only to start, mark paid and pay', () => {
    const switched = leg({
      slices: [{ lotId: 'l1', amount: 20, source: 'Card', pieceCreatedAt: hoursAgo(5) }] as never,
    });
    expect(cardMoneyOnPayNow(switched)).toBe(true);
    expect(
      cardMoneyOnPayNow(
        leg({ slices: [{ lotId: 'l2', amount: 20, source: 'PayNow', pieceCreatedAt: hoursAgo(5) }] as never }),
      ),
    ).toBe(false);
    expect(cardMoneyOnPayNow(card())).toBe(false);
    expect(legHandPayState(wd([switched]), switched, NOW, { id: 'a', owner: false })).toEqual({
      kind: 'disabled',
      reason: 'ownerOnly',
    });
    expect(legHandPayState(wd([switched]), switched, NOW, { id: 'a', owner: true })).toEqual({ kind: 'ready' });
    expect(choicesFor(switched, false)).toEqual([]);
    expect(choicesFor(switched, true).map(c => [c.via, c.cashOut])).toEqual([
      ['paynow', true],
      ['bank', true],
    ]);
    expect(isCashOutVia(switched, 'paynow')).toBe(true);
    expect(formErrors(switched, { ...defaultForm(switched), file: new File(['x'], 'r.png') }, true)).toEqual([
      'ack',
      'noteShort',
    ]);
  });
  it('a card-funded PayNow part that Failed or is stuck is owner only to start too (not only a Pending one)', () => {
    const slices = [{ lotId: 'l1', amount: 20, source: 'Card', pieceCreatedAt: hoursAgo(500) }] as never;
    const plain = { id: 'a', owner: false };
    const failed = leg({ slices, status: 'Failed', definitivelyFailed: true });
    expect(legHandPayState(wd([failed], 'Processing'), failed, NOW, plain)).toEqual({
      kind: 'disabled',
      reason: 'ownerOnly',
    });
    expect(legHandPayState(wd([failed], 'Processing'), failed, NOW, { id: 'a', owner: true })).toEqual({
      kind: 'ready',
    });
    const stuck = leg({ slices, status: 'Processing', handPayableFrom: hoursAgo(1) });
    expect(legHandPayState(wd([stuck], 'Processing'), stuck, NOW, plain)).toEqual({
      kind: 'disabled',
      reason: 'ownerOnly',
    });
    expect(legHandPayState(wd([stuck], 'Processing'), stuck, NOW, { id: 'a', owner: true })).toEqual({ kind: 'ready' });
    // a plain PayNow part (PayNow money) that failed stays open to a plain admin
    const plainFailed = leg({ status: 'Failed', definitivelyFailed: true });
    expect(legHandPayState(wd([plainFailed], 'Processing'), plainFailed, NOW, plain)).toEqual({ kind: 'ready' });
    // a hold the plain admin already has keeps working
    const held = { ...failed, handHeld: true, handHeldBy: 'a', handHeldAt: hoursAgo(1) } as WithdrawalLegRes;
    expect(legHandPayState(wd([held], 'Processing'), held, NOW, plain)).toEqual({ kind: 'holding' });
  });
  it('AT2: claim and switch are owner only, mark paid of a card-funded PayNow part too', () => {
    const failed = WITHDRAWALS[WID.singleCard]();
    const cardLegRes = failed.legs!.find(l => l.rail === 'Card')!;
    Object.assign(cardLegRes, { status: 'Failed', definitivelyFailed: true });
    expect(manualLegActionGate(failed, cardLegRes.id, 'claimManual', 'ready', false, true)).toEqual({
      allowed: true,
      reason: null,
    });
    expect(manualLegActionGate(failed, cardLegRes.id, 'claimManual', 'ready', false, false).reason).toBe('ownerOnly');

    const mixed = WITHDRAWALS[WID.cardFailed]();
    const id = mixed.legs!.find(l => l.rail === 'Card')!.id;
    expect(legActionGate(mixed, id, 'switchToPayNow', 'ready', false, true)).toEqual({ allowed: true, reason: null });
    expect(legActionGate(mixed, id, 'switchToPayNow', 'ready', false, false).reason).toBe('ownerOnly');
  });
});

describe('progress counter and the held-part rule for Reject / Cancel', () => {
  const mixedOf = (over: (legs: WithdrawalLegRes[]) => void): WithdrawalRes => {
    const w = WITHDRAWALS[WID.mixed]();
    over(w.legs!);
    return w;
  };
  it('counts parts paid by hand and parts paid normally, from the same list the rows come from', () => {
    const w = mixedOf(legs => {
      legs[0].status = 'Completed';
      legs[0].handPaidVia = 'paynow';
      legs[1].status = 'Completed';
    });
    const parts = dialogParts(w, NOW);
    expect(partsProgress(parts)).toEqual({ done: 2, total: 2 });
    const one = mixedOf(legs => {
      legs[0].status = 'Completed';
      legs[0].handPaidVia = 'paynow';
    });
    expect(partsProgress(dialogParts(one, NOW))).toEqual({ done: 1, total: 2 });
    expect(partsProgress(dialogParts(WITHDRAWALS[WID.mixed](), NOW))).toEqual({ done: 0, total: 2 });
  });
  it('a single part paid by hand reads "1 of 1"', () => {
    const w = WITHDRAWALS[WID.payNowOnly]();
    for (const l of w.legs!) {
      l.status = 'Completed';
      l.handPaidVia = 'paynow';
    }
    expect(partsProgress(dialogParts(w, NOW))).toEqual({ done: 1, total: 1 });
  });
  it('Reject and Cancel are blocked while ANY part is held for a hand payment', () => {
    expect(heldBlocksActions([{ handHeld: false }, { handHeld: true }])).toBe(true);
    expect(heldBlocksActions([{ handHeld: false }, { handHeld: null }, {}])).toBe(false);
    expect(heldBlocksActions([])).toBe(false);
    expect(heldBlocksActions(undefined)).toBe(false);
  });
});

describe("zinc round 4: the way of paying (and a cash-out's tick + reason) is decided before Start", () => {
  const none = blankForm(card());
  it('a blank form has no way chosen, so Start has something to ask for on every part', () => {
    expect(none.via).toBe('');
    expect(startErrors(leg(), blankForm(leg()), false)).toEqual(['via']);
    expect(startErrors(card(), none, false)).toEqual(['via']);
    expect(startErrors(card(), none, true)).toEqual(['via']);
  });
  it('a PayNow part: PayNow or bank is enough; a card refund is not on offer', () => {
    expect(startErrors(leg(), { ...none, via: 'paynow' }, false)).toEqual([]);
    expect(startErrors(leg(), { ...none, via: 'bank' }, false)).toEqual([]);
    expect(startErrors(leg(), { ...none, via: 'card_manual_refund' }, true)).toEqual(['via']);
  });
  it('a card part: the card refund needs nothing more; a cash-out is owner only, with the tick and 10+ characters', () => {
    expect(startErrors(card(), { ...none, via: 'card_manual_refund' }, false)).toEqual([]);
    expect(startErrors(card(), { ...none, via: 'paynow' }, false)).toEqual(['ownerOnly']);
    expect(startErrors(card(), { ...none, via: 'paynow' }, true)).toEqual(['ack', 'noteShort']);
    const short = { ...none, via: 'bank' as const, acknowledge: true, note: 'x'.repeat(CASH_OUT_NOTE_MIN - 1) };
    expect(startErrors(card(), short, true)).toEqual(['noteShort']);
    // the reason is counted trimmed
    expect(startErrors(card(), { ...short, note: ' '.repeat(20) + 'short' }, true)).toEqual(['noteShort']);
    expect(startErrors(card(), { ...short, note: 'x'.repeat(CASH_OUT_NOTE_MIN) }, true)).toEqual([]);
    expect(startErrors(card(), { ...short, note: 'x'.repeat(501) }, true)).toEqual(['noteLong']);
    expect(startErrors(card(), { ...short, acknowledge: false, note: 'x'.repeat(CASH_OUT_NOTE_MIN) }, true)).toEqual([
      'ack',
    ]);
  });
  it('a PayNow part funded by card money is a cash-out too: owner, tick and reason before Start', () => {
    const cashed = leg({ slices: [{ lotId: 'l1', amount: 10, source: 'Card' } as never] });
    expect(startErrors(cashed, { ...none, via: 'paynow' }, false)).toEqual(['ownerOnly']);
    expect(startErrors(cashed, { ...none, via: 'paynow' }, true)).toEqual(['ack', 'noteShort']);
  });
  it('Start sends the way always; the tick and the trimmed reason only for a cash-out', () => {
    expect(startFields(leg(), { ...none, via: 'paynow' }, false)).toEqual({ paidVia: 'paynow' });
    expect(
      startFields(card(), { ...none, via: 'card_manual_refund', note: 'ignored', acknowledge: true }, true),
    ).toEqual({ paidVia: 'card_manual_refund' });
    expect(
      startFields(card(), { ...none, via: 'bank', acknowledge: true, note: '  owner pays it out  ' }, true),
    ).toEqual({
      paidVia: 'bank',
      acknowledgeCardCashOut: true,
      note: 'owner pays it out',
    });
  });
  it('every new Start problem code is known with its status and has a text in en, ms and zh', () => {
    const codes = {
      paid_via_required: 400,
      card_funding_not_backed: 409,
      card_funding_unverified: 409,
      hand_hold_paid_via_differs: 409,
      hand_pay_note_too_long: 400,
      card_cash_out_owner_only: 403,
      card_cash_out_ack_required: 409,
      card_cash_out_note_required: 409,
      withdrawals_frozen: 409,
      late_check_unavailable: 409,
      card_money_unverified: 409,
      paid_via_invalid: 400,
    } as const;
    for (const [code, status] of Object.entries(codes)) {
      expect(PROBLEM_STATUS[code as keyof typeof PROBLEM_STATUS], code).toBe(status);
      for (const cat of [en, ms, zh]) {
        const text = (cat as unknown as { withdrawals: { pieces: { problem: Record<string, unknown> } } }).withdrawals
          .pieces.problem[code];
        expect(typeof text, code).toBe('string');
        expect((text as string).length, code).toBeGreaterThan(10);
      }
    }
  });
  it('the new texts exist in en, ms and zh (a string first: toMatch passes on undefined)', () => {
    for (const cat of [en, ms, zh]) {
      const t = (cat as { withdrawals: { payByHand: Record<string, unknown> } }).withdrawals.payByHand.howFirst;
      expect(typeof t).toBe('string');
      expect((t as string).length).toBeGreaterThan(5);
    }
  });
});

describe('#486 follow-up: a held PayNow part goes by the card-money decision zinc kept at Start, not by its slices now', () => {
  const cardSlices = [{ lotId: 'l1', amount: 20, source: 'Card', pieceCreatedAt: hoursAgo(5) }] as never;
  const cashSlices = [{ lotId: 'l2', amount: 20, source: 'PayNow', pieceCreatedAt: hoursAgo(5) }] as never;
  const file = new File(['x'], 'r.png', { type: 'image/png' });
  /** the PayNow part, held for 'a' and declared PayNow at Start */
  const held = (over: Partial<WithdrawalLegRes> = {}): WithdrawalLegRes =>
    leg({ handHeld: true, handHeldBy: 'a', handHoldPaidVia: 'paynow', ...over });
  const picked = (via: PartForm['via'], over: Partial<PartForm> = {}): PartForm => ({
    ...blankForm(),
    via,
    file,
    ...over,
  });
  const CASH_OUT = [
    { via: 'paynow', cashOut: true },
    { via: 'bank', cashOut: true },
  ];
  const PLAIN = [
    { via: 'paynow', cashOut: false },
    { via: 'bank', cashOut: false },
  ];

  it('cardMoneyHeld: the stored decision while the part is held; null when it is not held (a left-over value is never read), when the hold has none (legacy / older zinc), or on a card part', () => {
    expect(cardMoneyHeld(held({ handHoldCardMoney: true }))).toBe(true);
    expect(cardMoneyHeld(held({ handHoldCardMoney: false }))).toBe(false);
    expect(cardMoneyHeld(held({ handHoldCardMoney: null }))).toBeNull();
    expect(cardMoneyHeld(held({ handHoldCardMoney: undefined }))).toBeNull();
    expect(cardMoneyHeld(leg({ handHoldCardMoney: true }))).toBeNull();
    expect(cardMoneyHeld(leg({ handHeld: false, handHeldBy: 'a', handHoldCardMoney: true }))).toBeNull();
    expect(cardMoneyHeld(card({ handHeld: true, handHeldBy: 'a', handHoldCardMoney: true }))).toBeNull();
  });
  it('stored TRUE on a part whose slices are plain PayNow by now: still a cash-out, so owner only, with the tick and a reason', () => {
    const l = held({ slices: cashSlices, handHoldCardMoney: true });
    expect(cardMoneyOnPayNow(l)).toBe(false); // what the slices say now
    expect(needsOwner(l)).toBe(true);
    expect(choicesFor(l, false)).toEqual([]);
    expect(choicesFor(l, true)).toEqual(CASH_OUT);
    expect(isCashOutVia(l, 'bank')).toBe(true);
    expect(formErrors(l, picked('paynow'), true)).toEqual(['ack', 'noteShort']);
    expect(formErrors(l, picked('paynow', { acknowledge: true, note: 'the owner pays it out' }), true)).toEqual([]);
    expect(formFields(l, picked('bank', { acknowledge: true, note: ' the owner pays it out ' }), true)).toEqual({
      paidVia: 'bank',
      note: 'the owner pays it out',
      acknowledgeCardCashOut: true,
    });
    // a plain admin cannot pick it, and nothing of the tick is ever sent for them
    expect(formErrors(l, picked('paynow', { acknowledge: true, note: 'not theirs to pay' }), false)).toEqual([
      'ownerOnly',
    ]);
    expect(
      formFields(l, picked('paynow', { acknowledge: true, note: 'not theirs to pay' }), false).acknowledgeCardCashOut,
    ).toBe(false);
  });
  it('stored FALSE on a part whose slices say card money by now: not a cash-out, so any admin may pay it, with no tick and no reason', () => {
    const l = held({ slices: cardSlices, handHoldCardMoney: false });
    expect(cardMoneyOnPayNow(l)).toBe(true); // what the slices say now
    expect(needsOwner(l)).toBe(false);
    expect(choicesFor(l, false)).toEqual(PLAIN);
    expect(choicesFor(l, true)).toEqual(PLAIN);
    expect(isCashOutVia(l, 'paynow')).toBe(false);
    expect(isCashOutVia(l, 'bank')).toBe(false);
    for (const owner of [false, true]) {
      expect(formErrors(l, picked('bank'), owner)).toEqual([]);
      expect(formFields(l, picked('bank', { acknowledge: true, note: 'not asked for' }), owner)).toEqual({
        paidVia: 'bank',
        note: 'not asked for',
        acknowledgeCardCashOut: false,
      });
    }
  });
  it('null, or no field at all (a legacy hold, an older zinc): the part is read as it is now, as before', () => {
    for (const l of [held({ slices: cardSlices, handHoldCardMoney: null }), held({ slices: cardSlices })]) {
      expect(needsOwner(l)).toBe(true);
      expect(choicesFor(l, false)).toEqual([]);
      expect(choicesFor(l, true)).toEqual(CASH_OUT);
      expect(isCashOutVia(l, 'paynow')).toBe(true);
    }
    for (const l of [held({ slices: cashSlices, handHoldCardMoney: null }), held({ slices: cashSlices })]) {
      expect(needsOwner(l)).toBe(false);
      expect(choicesFor(l, false)).toEqual(PLAIN);
      expect(isCashOutVia(l, 'paynow')).toBe(false);
    }
  });
  it('a FREE part never reads a stored value: its slices decide (the rule before the hold)', () => {
    const stale = leg({ handHeld: false, handHoldCardMoney: true });
    expect(needsOwner(stale)).toBe(false);
    expect(choicesFor(stale, false)).toEqual(PLAIN);
    expect(legHandPayState(wd([stale]), stale, NOW, { id: 'a', owner: false })).toEqual({ kind: 'ready' });
    const cardNow = leg({ slices: cardSlices, handHeld: false, handHoldCardMoney: false });
    expect(needsOwner(cardNow)).toBe(true);
    expect(choicesFor(cardNow, false)).toEqual([]);
    expect(legHandPayState(wd([cardNow]), cardNow, NOW, { id: 'a', owner: false })).toEqual({
      kind: 'disabled',
      reason: 'ownerOnly',
    });
  });
  it('a card part keeps its own rule whatever the hold stored: the way of paying decides there', () => {
    for (const stored of [true, false, null]) {
      const refunded = card({
        handHeld: true,
        handHeldBy: 'a',
        handHoldPaidVia: 'card_manual_refund',
        handHoldCardMoney: stored,
      });
      for (const owner of [false, true]) {
        expect(choicesFor(refunded, owner)).toEqual([{ via: 'card_manual_refund', cashOut: false }]);
        expect(formErrors(refunded, picked('card_manual_refund', { refundId: 'rfd_1' }), owner)).toEqual([]);
        expect(formFields(refunded, picked('card_manual_refund', { refundId: 'rfd_1' }), owner)).toEqual({
          paidVia: 'card_manual_refund',
          refundId: 'rfd_1',
          acknowledgeCardCashOut: false,
        });
      }
      expect(isCashOutVia(refunded, 'card_manual_refund')).toBe(false);
      const cashed = card({ handHeld: true, handHeldBy: 'a', handHoldPaidVia: 'bank', handHoldCardMoney: stored });
      expect(choicesFor(cashed, true)).toEqual(CASH_OUT);
      expect(isCashOutVia(cashed, 'paynow')).toBe(true);
      expect(isCashOutVia(cashed, 'bank')).toBe(true);
      expect(isCashOutVia(cashed, 'card_manual_refund')).toBe(false);
    }
  });
});
