import { describe, expect, it } from 'vitest';
import type { WithdrawalLegRes, WithdrawalRes } from '$lib/api/core/data-contracts';
import {
  WID,
  WITHDRAWALS,
  failedPayout,
  sampleCardLeg,
  samplePayNowLeg,
  samplePrincipal,
  sampleWithdrawal,
} from '$lib/api/pieces-mock/fixtures';
import {
  customerCanCancelPieces,
  expectedLegsFor,
  legsSignature,
  executableLegs,
  legActionGate,
  legPayoutStage,
  legReceiptUrl,
  legView,
  needsPayNowDetailsForm,
  parsePiecesWithdrawal,
  piecesApproveAvailability,
  piecesApproveGate,
  piecesWithdrawalView,
  resyncAllowed,
} from './legs';
import {
  isPiecesFlow,
  canApproveWithdrawal,
  parseWithdrawalPrincipal,
  pendingActionsAllowed,
  pendingNonPaymentActionsAllowed,
} from '../approval';

const w = (id: string): WithdrawalRes => WITHDRAWALS[id]();
/** a leg Airwallex has confirmed (refund id / transfer id), so Approve would not re-drive it */
const confirmed = (leg: WithdrawalLegRes): WithdrawalLegRes =>
  leg.rail === 'Card'
    ? {
        ...leg,
        refund: {
          paymentIntentId: 'i',
          airwallexRefundId: 'rf_1',
          amount: leg.gross,
          status: 'Created',
          createdAt: '2026-12-18T03:20:00Z',
        },
      }
    : {
        ...leg,
        payout: {
          ...failedPayout,
          definitivelyFailed: false,
          gatewayStatus: 'PROCESSING',
          lastError: null as string | null,
        },
      };
const mixed = () => w(WID.mixed);
const l1Id = (x: WithdrawalRes) => x.legs![1].id;
const withLegs = (base: WithdrawalRes, f: (legs: WithdrawalLegRes[]) => WithdrawalLegRes[]): WithdrawalRes => ({
  ...base,
  legs: f(structuredClone(base.legs ?? [])),
});
const setPrincipal = (base: WithdrawalRes, over: Record<string, unknown>): WithdrawalRes => ({
  ...base,
  principal: { ...base.principal, ...over } as never,
});

describe('parsePiecesWithdrawal / principal parsing', () => {
  it('accepts every Pieces fixture and refuses partial or malformed payloads', () => {
    for (const id of [
      WID.cardOnly,
      WID.mixed,
      WID.unverified,
      WID.cardFailed,
      WID.detailsRequired,
      WID.completed,
      WID.payNowOnly,
      WID.failover,
    ])
      expect(parsePiecesWithdrawal(w(id)), id).not.toBeNull();
    expect(parsePiecesWithdrawal(w(WID.legacy))).toBeNull();
    expect(parsePiecesWithdrawal({ ...mixed(), legs: undefined })).toBeNull();
    expect(
      parsePiecesWithdrawal(withLegs(mixed(), l => [{ ...l[0], definitivelyFailed: undefined as never }])),
    ).toBeNull();
    expect(parsePiecesWithdrawal(withLegs(mixed(), l => [{ ...l[0], status: 'Weird' as never }]))).toBeNull();
    expect(parsePiecesWithdrawal(withLegs(mixed(), l => [{ ...l[1], payout: { fee: 1 } as never }]))).toBeNull();
    expect(parsePiecesWithdrawal(null)).toBeNull();
  });

  it('a Pieces principal (method "Pieces", no payNowNumber) parses, an unknown flow does not', () => {
    expect(parseWithdrawalPrincipal(mixed().principal)).not.toBeNull();
    expect(parseWithdrawalPrincipal({ ...mixed().principal, flow: 'Other' })).toBeNull();
    expect(parseWithdrawalPrincipal({ ...mixed().principal, record: { amount: 46, method: 5 } })).toBeNull();
  });

  it('legacy principals are unchanged: method must still be PayNow or CardRefund', () => {
    expect(parseWithdrawalPrincipal(w(WID.legacy).principal)).not.toBeNull();
    expect(
      parseWithdrawalPrincipal({
        ...w(WID.legacy).principal,
        record: { amount: 1, method: 'Pieces', payNowNumber: null },
      }),
    ).toBeNull();
  });

  it('the legacy approve / cancel / manual-pay gates NEVER open for a Pieces principal', () => {
    const p = mixed().principal;
    expect(isPiecesFlow(p)).toBe(true);
    expect(canApproveWithdrawal(p)).toBe(false);
    expect(pendingActionsAllowed(p, 'ready')).toBe(false);
    expect(pendingNonPaymentActionsAllowed(p, 'ready')).toBe(false);
  });
});

describe('Approve gate (per leg, 393 rules kept)', () => {
  it('a fresh Pending, fully verified withdrawal can be approved (no payout created yet)', () => {
    expect(piecesApproveGate(mixed())).toEqual({ allowed: true, reason: null });
    expect(piecesApproveGate(w(WID.cardOnly)).allowed).toBe(true);
    expect(piecesApproveGate(w(WID.payNowOnly)).allowed).toBe(true);
  });

  it('is disabled with a reason when any leg is unverified', () => {
    expect(piecesApproveGate(w(WID.unverified))).toEqual({ allowed: false, reason: 'unverified' });
    const oneLeg = withLegs(mixed(), l => l.map((x, i) => (i === 1 ? { ...x, verified: false } : x)));
    expect(piecesApproveGate(oneLeg).reason).toBe('unverified');
    expect(piecesApproveGate(setPrincipal(mixed(), { verified: false })).reason).toBe('unverified');
  });

  it('an unverified leg that the fee fully absorbed does not block (it never executes)', () => {
    const absorbed = withLegs(mixed(), l =>
      l.map((x, i) =>
        i === 1 ? { ...x, verified: false, absorbedByFee: true, net: 0, status: 'Skipped' as const } : x,
      ),
    );
    expect(piecesApproveGate(absorbed).allowed).toBe(true);
  });

  it('refuses a finished withdrawal', () => {
    for (const status of ['Completed', 'Cancel', 'Rejected'])
      expect(piecesApproveGate(setPrincipal(mixed(), { status: { status } })).reason).toBe('status');
  });

  it('Processing / parked: only still-Pending legs can be paid ("Pay remaining legs"), others only block themselves', () => {
    const started = (status: 'Processing' | 'RequireManualIntervention') =>
      setPrincipal(
        withLegs(mixed(), l => l.map(x => confirmed({ ...x, status: 'Processing' as const }))),
        { status: { status } },
      );
    for (const status of ['Processing', 'RequireManualIntervention'] as const)
      expect(piecesApproveGate(started(status))).toEqual({ allowed: false, reason: 'nothingToPay' });
    // failover: the PayNow leg already completed, the new PayNow leg is Pending and disjoint
    const f = w(WID.failover);
    const card = f.legs![0];
    const switched = withLegs(f, l => [
      { ...l[0], status: 'SwitchedToPayNow' as const, definitivelyFailed: false },
      l[1],
      samplePayNowLeg({ id: 'new-leg', fee: 0, gross: 20, net: 20 }),
    ]);
    expect(card.status).toBe('Failed');
    expect(piecesApproveGate(switched)).toEqual({ allowed: true, reason: null });
    expect(piecesApproveGate(setPrincipal(switched, { status: { status: 'Processing' } })).allowed).toBe(true);
    expect(executableLegs(switched).map(l => l.id)).toEqual(['new-leg']);
    // an in-flight sibling does not stop the new leg, a post-settlement failure anywhere does
    const inflight = withLegs(switched, l =>
      l.map(x =>
        x.id === l[1].id
          ? {
              ...x,
              status: 'Processing' as const,
              payout: {
                ...failedPayout,
                definitivelyFailed: false,
                gatewayStatus: 'PROCESSING',
                lastError: null as string | null,
              },
            }
          : x,
      ),
    );
    expect(piecesApproveGate(inflight).allowed).toBe(true);
    const post = withLegs(switched, l =>
      l.map(x =>
        x.id === l[1].id
          ? { ...x, payout: { ...failedPayout, definitivelyFailed: false, postSettlementFailure: true } }
          : x,
      ),
    );
    expect(piecesApproveGate(post).reason).toBe('postSettlement');
    // the new leg itself still needs verification and a rail that works
    expect(
      piecesApproveGate(withLegs(switched, l => l.map(x => (x.id === 'new-leg' ? { ...x, verified: false } : x))))
        .reason,
    ).toBe('unverified');
    expect(
      piecesApproveGate(
        withLegs(switched, l => l.map(x => (x.id === 'new-leg' ? { ...x, status: 'Processing' as const } : x))),
      ).reason,
    ).toBe('unconfirmed');
  });

  it('a retired (switched) leg does not block a Pending withdrawal; the leg that took its slices is paid', () => {
    const switched = withLegs(mixed(), l => [
      { ...l[0], status: 'SwitchedToPayNow' as const },
      l[1],
      samplePayNowLeg({ id: 'took-over', fee: 0, gross: 20, net: 20 }),
    ]);
    expect(piecesApproveGate(switched).allowed).toBe(true);
    expect(executableLegs(switched).map(x => x.id)).toEqual([l1Id(switched), 'took-over']);
  });

  it('an unconfirmed in-flight leg blocks Approve: the same press would silently re-drive it (v1.8)', () => {
    const base = withLegs(mixed(), l => [{ ...l[0], status: 'Processing' as const }, l[1]]);
    expect(piecesApproveGate(base)).toEqual({ allowed: false, reason: 'unconfirmed' });
    expect(piecesApproveGate(setPrincipal(base, { status: { status: 'Processing' } })).reason).toBe('unconfirmed');
    // once Airwallex confirmed it, only the Pending leg is paid
    const ok = withLegs(base, l => [confirmed(l[0]), l[1]]);
    expect(piecesApproveGate(setPrincipal(ok, { status: { status: 'Processing' } })).allowed).toBe(true);
    // a Completed sibling (failover) never blocks a Pending withdrawal
    const done = withLegs(mixed(), l => [{ ...l[0], status: 'Completed' as const }, l[1]]);
    expect(piecesApproveGate(done).allowed).toBe(true);
  });

  it('refuses when any refund or payout has started (never approve over evidence of a payment)', () => {
    const refund = { paymentIntentId: 'i', amount: 20, status: 'Created', createdAt: '2026-12-18T03:20:00Z' };
    expect(piecesApproveGate(withLegs(mixed(), l => l.map((x, i) => (i === 0 ? { ...x, refund } : x)))).reason).toBe(
      'inFlight',
    );
    // Processing and confirmed by Airwallex: in flight, never approved over; unconfirmed: would be re-driven
    expect(
      piecesApproveGate(
        withLegs(mixed(), l => l.map((x, i) => (i === 0 ? confirmed({ ...x, status: 'Processing' as const }) : x))),
      ).reason,
    ).toBe('inFlight');
    expect(
      piecesApproveGate(
        withLegs(mixed(), l => l.map((x, i) => (i === 0 ? { ...x, status: 'Processing' as const } : x))),
      ).reason,
    ).toBe('unconfirmed');
    const inFlightPayout = {
      ...failedPayout,
      definitivelyFailed: false,
      gatewayStatus: 'PROCESSING',
      lastError: null as string | null,
    };
    expect(
      piecesApproveGate(withLegs(mixed(), l => l.map((x, i) => (i === 1 ? { ...x, payout: inFlightPayout } : x))))
        .reason,
    ).toBe('inFlight');
  });

  it('a PayNow payout is retriable only when Airwallex DEFINITIVELY failed it; absence of the flag is not permission', () => {
    const definitive = withLegs(mixed(), l => l.map((x, i) => (i === 1 ? { ...x, payout: failedPayout } : x)));
    expect(piecesApproveGate(definitive).allowed).toBe(true);
    const ambiguous = withLegs(mixed(), l =>
      l.map((x, i) => (i === 1 ? { ...x, payout: { ...failedPayout, definitivelyFailed: false } } : x)),
    );
    expect(piecesApproveGate(ambiguous).reason).toBe('inFlight');
    const postSettlement = withLegs(mixed(), l =>
      l.map((x, i) =>
        i === 1 ? { ...x, payout: { ...failedPayout, definitivelyFailed: false, postSettlementFailure: true } } : x,
      ),
    );
    expect(piecesApproveGate(postSettlement).reason).toBe('postSettlement');
  });

  it('a definitively failed card leg must be resolved (switch / mark paid), not re-approved', () => {
    const failed = withLegs(mixed(), l =>
      l.map((x, i) => (i === 0 ? { ...x, status: 'Failed' as const, definitivelyFailed: true } : x)),
    );
    expect(piecesApproveGate(failed).reason).toBe('needsLegResolution');
  });

  it('needs PayNow details to exist when a PayNow leg will run; no legs = nothing to approve', () => {
    expect(piecesApproveGate(setPrincipal(mixed(), { payNowPhone: null })).reason).toBe('noDetails');
    // no legs at all cannot add up to the withdrawal's total: unreadable, never "nothing to do"
    expect(piecesApproveGate(withLegs(mixed(), () => [])).reason).toBe('invalid');
    const allAbsorbed = withLegs(mixed(), l =>
      l.map(x => ({ ...x, absorbedByFee: true, net: 0, status: 'Skipped' as const })),
    );
    expect(piecesApproveGate(allAbsorbed).reason).toBe('noLegs');
    expect(piecesApproveGate({ ...mixed(), legs: undefined } as never).reason).toBe('invalid');
  });

  it('the ambiguous-response lock comes first: any non-ready approval state disables Approve', () => {
    for (const state of ['submitting', 'refreshing', 'unknown', 'blocked', 'complete'] as const)
      expect(piecesApproveAvailability(mixed(), state)).toEqual({ allowed: false, reason: 'locked' });
    expect(piecesApproveAvailability(mixed(), 'ready').allowed).toBe(true);
  });
});

describe('leg actions (Switch to PayNow / Mark paid)', () => {
  const failedCard = () => w(WID.cardFailed);
  const cardId = () => failedCard().legs![0].id;

  it('enabled only for a leg that DEFINITIVELY failed', () => {
    expect(legActionGate(failedCard(), cardId(), 'switchToPayNow', 'ready')).toEqual({ allowed: true, reason: null });
    expect(legActionGate(failedCard(), cardId(), 'markPaid', 'ready')).toEqual({ allowed: true, reason: null });
  });

  it('refused for a leg that is merely Pending, Processing or Failed-but-not-definitive', () => {
    const pending = mixed();
    expect(legActionGate(pending, pending.legs![0].id, 'switchToPayNow', 'ready').reason).toBe('notFailed');
    expect(legActionGate(pending, pending.legs![0].id, 'markPaid', 'ready').reason).toBe('notFailed');
    const soft = withLegs(failedCard(), l => l.map((x, i) => (i === 0 ? { ...x, definitivelyFailed: false } : x)));
    expect(legActionGate(soft, cardId(), 'switchToPayNow', 'ready').reason).toBe('notFailed');
    const processing = withLegs(failedCard(), l =>
      l.map((x, i) => (i === 0 ? { ...x, status: 'Processing' as const, definitivelyFailed: false } : x)),
    );
    expect(legActionGate(processing, cardId(), 'markPaid', 'ready').reason).toBe('notFailed');
  });

  it('Switch is for card legs only; a PayNow leg can only be marked paid, and only after its payout definitively failed', () => {
    const pnFailed = withLegs(failedCard(), l =>
      l.map((x, i) =>
        i === 1 ? { ...x, status: 'Failed' as const, definitivelyFailed: true, payout: failedPayout } : x,
      ),
    );
    const pnId = pnFailed.legs![1].id;
    expect(legActionGate(pnFailed, pnId, 'switchToPayNow', 'ready').reason).toBe('wrongRail');
    expect(legActionGate(pnFailed, pnId, 'markPaid', 'ready').allowed).toBe(true);
    // a Completed leg is never failed, whatever it once was (v1.9): such a payload is refused
    expect(
      parsePiecesWithdrawal(
        withLegs(pnFailed, l => l.map((x, i) => (i === 1 ? { ...x, status: 'Completed' as const } : x))),
      ),
    ).toBeNull();
  });

  it('never after a post-settlement failure (finance reconciles by hand)', () => {
    const post = withLegs(failedCard(), l =>
      l.map((x, i) =>
        i === 1
          ? {
              ...x,
              status: 'Failed' as const,
              definitivelyFailed: false,
              payout: { ...failedPayout, definitivelyFailed: false, postSettlementFailure: true },
            }
          : x,
      ),
    );
    expect(legActionGate(post, post.legs![1].id, 'markPaid', 'ready').reason).toBe('postSettlement');
  });

  it('locked while an approval/leg request is in flight or unresolved', () => {
    for (const state of ['submitting', 'refreshing', 'unknown'] as const)
      expect(legActionGate(failedCard(), cardId(), 'markPaid', state).reason).toBe('locked');
    expect(legActionGate(failedCard(), cardId(), 'markPaid', 'ready', true).reason).toBe('locked');
  });

  it('refused on a finished withdrawal, an unknown leg, or unreadable data', () => {
    expect(
      legActionGate(setPrincipal(failedCard(), { status: { status: 'Completed' } }), cardId(), 'markPaid', 'ready')
        .reason,
    ).toBe('terminal');
    expect(legActionGate(failedCard(), 'nope', 'markPaid', 'ready').reason).toBe('invalid');
    expect(legActionGate({ ...failedCard(), legs: undefined } as never, cardId(), 'markPaid', 'ready').reason).toBe(
      'invalid',
    );
  });

  it('Re-sync is allowed on a live withdrawal and not while a request is in flight or after it is final', () => {
    expect(resyncAllowed(mixed(), 'ready')).toBe(true);
    expect(resyncAllowed(w(WID.unverified), 'blocked')).toBe(true);
    expect(resyncAllowed(mixed(), 'submitting')).toBe(false);
    expect(resyncAllowed(mixed(), 'refreshing')).toBe(false);
    expect(resyncAllowed(w(WID.completed), 'ready')).toBe(false);
  });
});

describe('customer redaction (same rule as 393: no lastError / admin diagnostics)', () => {
  const secrets = ['ADMIN-ONLY', 'tr_sample_1', 'int_sample_1', 'beneficiary bank rejected', 'card scheme declined'];

  it('the customer view of every fixture contains none of the admin diagnostics', () => {
    for (const id of [WID.cardFailed, WID.mixed, WID.completed, WID.failover]) {
      const json = JSON.stringify(piecesWithdrawalView(w(id), { admin: false }));
      for (const s of secrets) expect(json, `${id} leaks ${s}`).not.toContain(s);
    }
  });
  it('leg diagnostics and sync info are null for customers, present for admins', () => {
    const cust = piecesWithdrawalView(mixed(), { admin: false });
    expect(cust.sync).toBeNull();
    expect(cust.legs.every(l => l.diagnostics === null)).toBe(true);
    const adm = piecesWithdrawalView(mixed(), { admin: true });
    expect(adm.sync?.diff).toEqual([{ lotId: expect.any(String), field: 'refundRoom', before: 30, after: 25 }]);
    expect(adm.legs.every(l => l.diagnostics !== null)).toBe(true);
  });
  it('admins do see the failure text', () => {
    const adm = JSON.stringify(piecesWithdrawalView(w(WID.cardFailed), { admin: true }));
    expect(adm).toContain('card scheme declined');
    const pn = withLegs(w(WID.cardFailed), l => l.map((x, i) => (i === 1 ? { ...x, payout: failedPayout } : x)));
    expect(JSON.stringify(piecesWithdrawalView(pn, { admin: true }))).toContain('beneficiary bank rejected');
    expect(JSON.stringify(piecesWithdrawalView(pn, { admin: false }))).not.toContain('beneficiary bank rejected');
  });
});

describe('leg views', () => {
  it('card leg: card label, amounts, refund stage; PayNow leg: payout stage', () => {
    const completed = w(WID.completed);
    const [card, pn] = completed.legs!.map(l => legView(l, { admin: false }));
    expect(card).toMatchObject({
      rail: 'Card',
      cardLabel: 'Visa •••• 4242',
      gross: 20,
      fee: 0,
      net: 20,
      completed: true,
    });
    expect(card.refund?.stage).toBe('settled');
    expect(pn).toMatchObject({ rail: 'PayNow', cardLabel: null, gross: 26, fee: 1.15, net: 24.85, payout: 'paid' });
  });
  it('payout stage for a PayNow leg', () => {
    const leg = samplePayNowLeg();
    expect(legPayoutStage(leg)).toBe('none');
    expect(legPayoutStage({ ...leg, status: 'Processing' })).toBe('sending');
    expect(
      legPayoutStage({
        ...leg,
        status: 'Processing',
        payout: { ...failedPayout, gatewayStatus: 'IN_APPROVAL', definitivelyFailed: false },
      }),
    ).toBe('awaitingApproval');
    expect(legPayoutStage({ ...leg, status: 'Failed', definitivelyFailed: true, payout: failedPayout })).toBe('failed');
    expect(legPayoutStage({ ...leg, status: 'Failed', definitivelyFailed: false })).toBe('unknown');
    expect(legPayoutStage({ ...leg, absorbedByFee: true })).toBe('none');
    expect(legPayoutStage({ ...samplePayNowLeg(), rail: 'Card' })).toBe('none');
  });
  it('an absorbed leg is flagged so nothing is shown as sent', () => {
    const v = legView(sampleCardLeg({ absorbedByFee: true, net: 0, status: 'Skipped' }), { admin: false });
    expect(v.absorbedByFee).toBe(true);
    expect(v.net).toBe(0);
  });
});

describe('receipts: one per PayNow leg, from the leg only', () => {
  it('each completed PayNow leg gets its own receipt; principal.payoutReceipt is never read', () => {
    const first = samplePayNowLeg({
      id: 'p1',
      status: 'Completed',
      receipt: { key: 'a', url: 'https://example.com/a.pdf' },
      payout: { ...failedPayout, gatewayStatus: 'PAID', definitivelyFailed: false },
    });
    const second = samplePayNowLeg({
      id: 'p2',
      status: 'Completed',
      fee: 0,
      receipt: { key: 'b', url: 'https://example.com/b.pdf' },
      payout: { ...failedPayout, gatewayStatus: 'PAID', definitivelyFailed: false },
    });
    const wd = sampleWithdrawal(
      samplePrincipal('x', { payoutReceipt: { key: 'legacy', url: 'https://example.com/legacy.pdf' } }),
      [first, second],
    );
    expect(legReceiptUrl(wd, first)).toBe('https://example.com/a.pdf');
    expect(legReceiptUrl(wd, second)).toBe('https://example.com/b.pdf');
    const noOwn: WithdrawalLegRes = { ...second, receipt: null };
    expect(legReceiptUrl(wd, noOwn)).toBeNull();
  });
  it('no receipt for a card leg, an unpaid leg, or a payout later rejected', () => {
    const wd = w(WID.completed);
    expect(legReceiptUrl(wd, wd.legs![0])).toBeNull();
    expect(legReceiptUrl(wd, wd.legs![1])).toBe('https://example.com/receipt.pdf');
    expect(legReceiptUrl(wd, { ...wd.legs![1], status: 'Processing' })).toBeNull();
    expect(
      legReceiptUrl(wd, {
        ...wd.legs![1],
        payout: { ...failedPayout, postSettlementFailure: true, definitivelyFailed: false },
      }),
    ).toBeNull();
  });
  it('a failover withdrawal renders each PayNow leg as its own line', () => {
    const f = w(WID.failover);
    const v = piecesWithdrawalView(f, { admin: false });
    expect(v.legs.filter(l => l.rail === 'PayNow')).toHaveLength(1);
    const two = withLegs(f, l => [
      { ...l[0], status: 'SwitchedToPayNow' as const, definitivelyFailed: false },
      l[1],
      samplePayNowLeg({ id: 'second', fee: 0, gross: 20, net: 20 }),
    ]);
    expect(piecesWithdrawalView(two, { admin: false }).legs.filter(l => l.rail === 'PayNow')).toHaveLength(2);
    expect(parsePiecesWithdrawal(two)).not.toBeNull();
  });
});

describe('customer-only affordances', () => {
  it('the PayNow details form appears only for the customer on a paynow_details_required RMI', () => {
    const d = w(WID.detailsRequired);
    expect(needsPayNowDetailsForm(d, false)).toBe(true);
    expect(needsPayNowDetailsForm(d, true)).toBe(false);
    expect(needsPayNowDetailsForm(w(WID.cardFailed), false)).toBe(false);
    expect(needsPayNowDetailsForm(setPrincipal(d, { status: { status: 'Pending' } }), false)).toBe(false);
    expect(needsPayNowDetailsForm(w(WID.legacy), false)).toBe(false);
  });
  it('cancel is for a Pending withdrawal where nothing has started', () => {
    expect(customerCanCancelPieces(mixed())).toBe(true);
    expect(customerCanCancelPieces(w(WID.completed))).toBe(false);
    const started = withLegs(mixed(), l => l.map((x, i) => (i === 0 ? { ...x, status: 'Processing' as const } : x)));
    expect(customerCanCancelPieces(started)).toBe(false);
    expect(customerCanCancelPieces(setPrincipal(mixed(), { status: { status: 'Processing' } }))).toBe(false);
    expect(customerCanCancelPieces({ ...mixed(), legs: undefined } as never)).toBe(false);
  });
});

describe('contract v1.3: railChanged card leg', () => {
  const changed = () => w(WID.railChanged);
  const cardId = () => changed().legs![0].id;

  it('Approve is refused until the leg is switched', () => {
    expect(piecesApproveGate(changed())).toEqual({ allowed: false, reason: 'railChanged' });
    expect(piecesApproveAvailability(changed(), 'ready').allowed).toBe(false);
  });
  it('Switch to PayNow is allowed for the still-Pending card leg; Mark paid is not (nothing was attempted)', () => {
    expect(legActionGate(changed(), cardId(), 'switchToPayNow', 'ready')).toEqual({ allowed: true, reason: null });
    expect(legActionGate(changed(), cardId(), 'markPaid', 'ready').reason).toBe('notFailed');
  });
  it('not once a refund exists for it, nor when the flag is absent or the leg is not a card leg', () => {
    const refund = { paymentIntentId: 'i', amount: 20, status: 'Created', createdAt: '2026-12-18T03:20:00Z' };
    expect(
      legActionGate(
        withLegs(changed(), l => l.map((x, i) => (i === 0 ? { ...x, refund } : x))),
        cardId(),
        'switchToPayNow',
        'ready',
      ).allowed,
    ).toBe(false);
    expect(
      legActionGate(
        withLegs(changed(), l => l.map((x, i) => (i === 0 ? { ...x, railChanged: false } : x))),
        cardId(),
        'switchToPayNow',
        'ready',
      ).reason,
    ).toBe('notFailed');
    expect(legActionGate(changed(), changed().legs![1].id, 'switchToPayNow', 'ready').reason).toBe('wrongRail');
  });
  it('a malformed railChanged is refused', () => {
    expect(parsePiecesWithdrawal(withLegs(changed(), l => [{ ...l[0], railChanged: 'yes' as never }]))).toBeNull();
  });
});

describe('strict parsing: a partial GET can never prove that nothing started', () => {
  const omit = (leg: WithdrawalLegRes, key: string) => {
    const copy = { ...leg } as Record<string, unknown>;
    delete copy[key];
    return copy as unknown as WithdrawalLegRes;
  };
  it('refuses a leg that omits refund, payout, railChanged or definitivelyFailed', () => {
    for (const key of ['refund', 'payout', 'railChanged', 'definitivelyFailed'])
      expect(parsePiecesWithdrawal(withLegs(mixed(), l => [omit(l[0], key), l[1]])), key).toBeNull();
    expect(piecesApproveGate(withLegs(mixed(), l => [omit(l[0], 'refund'), l[1]])).reason).toBe('invalid');
  });
  it('requires method "Pieces", a boolean verified flag and unique leg ids', () => {
    expect(
      parsePiecesWithdrawal(setPrincipal(mixed(), { record: { amount: 46, method: 'PayNow', payNowNumber: null } })),
    ).toBeNull();
    expect(
      parsePiecesWithdrawal(setPrincipal(mixed(), { record: { amount: 46, method: 'whatever', payNowNumber: null } })),
    ).toBeNull();
    expect(parsePiecesWithdrawal(setPrincipal(mixed(), { verified: undefined }))).toBeNull();
    expect(parsePiecesWithdrawal(withLegs(mixed(), l => [l[0], { ...l[1], id: l[0].id }]))).toBeNull();
  });
  it('refuses a leg whose own evidence contradicts itself', () => {
    const settled = { paymentIntentId: 'i', amount: 20, status: 'Settled', createdAt: '2026-12-18T03:20:00Z' };
    // "definitively failed" next to a settled refund would enable Switch / Mark paid on money that already left
    expect(
      parsePiecesWithdrawal(
        withLegs(mixed(), l => [
          { ...l[0], status: 'Failed' as const, definitivelyFailed: true, refund: settled },
          l[1],
        ]),
      ),
    ).toBeNull();
    // definitive failure on a leg that is not Failed
    expect(parsePiecesWithdrawal(withLegs(mixed(), l => [{ ...l[0], definitivelyFailed: true }, l[1]]))).toBeNull();
    // a card leg with a payout, a PayNow leg with a refund
    expect(parsePiecesWithdrawal(withLegs(mixed(), l => [{ ...l[0], payout: failedPayout }, l[1]]))).toBeNull();
    expect(parsePiecesWithdrawal(withLegs(mixed(), l => [l[0], { ...l[1], refund: settled }]))).toBeNull();
    // definitive failure never survives completion (v1.9: false once Completed, incl. mark-paid)
    expect(
      parsePiecesWithdrawal(
        withLegs(mixed(), l => [l[0], { ...l[1], status: 'Completed' as const, definitivelyFailed: true }]),
      ),
    ).toBeNull();
  });
  it('customer cancel needs at least one leg', () => {
    expect(customerCanCancelPieces(withLegs(mixed(), () => []))).toBe(false);
  });
  it('re-judging the approval lock needs a fresh, valid read', async () => {
    const { reevaluatePiecesApproval } = await import('./legs');
    const unique = structuredClone(mixed());
    unique.principal.id = 'reeval-1';
    expect(await reevaluatePiecesApproval('reeval-1', async () => ({ principal: unique.principal }))).toBeNull();
  });
});

describe('v1.8/v1.9 additions', () => {
  it('customer can cancel a Pending withdrawal whose only other legs were retired or are untouched', () => {
    const switched = withLegs(mixed(), l => [
      { ...l[0], status: 'SwitchedToPayNow' as const },
      l[1],
      samplePayNowLeg({ id: 'took-over', fee: 0, gross: 20, net: 20 }),
    ]);
    expect(customerCanCancelPieces(switched)).toBe(true);
    const started = withLegs(switched, l =>
      l.map(x => (x.id === 'took-over' ? confirmed({ ...x, status: 'Processing' as const }) : x)),
    );
    expect(customerCanCancelPieces(started)).toBe(false);
  });
  it('the reviewed legs are a stable, comparable signature', () => {
    const a = mixed();
    expect(expectedLegsFor(a).map(l => l.legId)).toEqual(a.legs!.map(l => l.id));
    expect(expectedLegsFor(a)[0]).toEqual({ legId: a.legs![0].id, status: 'Pending', gross: 20, net: 20 });
    expect(legsSignature(a)).toBe(legsSignature(mixed()));
    const bigger = withLegs(a, l => l.map((x, i) => (i === 1 ? { ...x, gross: x.gross + 1, net: x.net + 1 } : x)));
    expect(legsSignature(bigger)).not.toBe(legsSignature(a));
    const fewer = withLegs(a, l => l.map((x, i) => (i === 0 ? { ...x, status: 'Processing' as const } : x)));
    expect(legsSignature(fewer)).not.toBe(legsSignature(a));
  });
  it('a missing sibling leg is caught: the legs must add up to the withdrawal total', () => {
    const missing = withLegs(mixed(), l => [l[0]]);
    expect(parsePiecesWithdrawal(missing)).toBeNull();
    expect(piecesApproveGate(missing).reason).toBe('invalid');
    expect(customerCanCancelPieces(missing)).toBe(false);
  });
  it('slices must be well-formed', () => {
    expect(parsePiecesWithdrawal(withLegs(mixed(), l => [{ ...l[0], slices: [null as never] }, l[1]]))).toBeNull();
  });
  it('a Failed leg is not paid again by Approve: only Pending legs are executed', () => {
    const f = withLegs(w(WID.failover), l => [
      { ...l[0], status: 'SwitchedToPayNow' as const, definitivelyFailed: false },
      { ...l[1], status: 'Failed' as const, definitivelyFailed: true, payout: failedPayout },
      samplePayNowLeg({ id: 'later', fee: 0, gross: 20, net: 20 }),
    ]);
    expect(executableLegs(f).map(x => x.id)).toEqual(['later']);
  });
});
