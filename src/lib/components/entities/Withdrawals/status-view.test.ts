import { describe, expect, it } from 'vitest';
import type { WithdrawalLegRes, WithdrawalPayoutRes, WithdrawalRes } from '$lib/api/core/data-contracts';
import {
  SOURCE_REF,
  WID,
  WITHDRAWALS,
  failedPayout,
  sampleCardLeg,
  samplePayNowLeg,
  samplePrincipal,
  sampleWithdrawal,
} from '$lib/api/pieces-mock/fixtures';
import { buildStatusView, formatPhone, type StepState, type StatusView } from './status-view';

const states = (v: StatusView): StepState[] => v.steps.map(s => s.state);
const ids = (v: StatusView): string[] => v.steps.map(s => s.id);
const REQUESTED_AT = '2026-12-18T03:13:10Z';

const paidPayout: WithdrawalPayoutRes = {
  ...failedPayout,
  gatewayStatus: 'PAID',
  definitivelyFailed: false,
  lastError: null,
};
const settledRefund = {
  paymentIntentId: 'int_1',
  amount: 29.25,
  status: 'Settled',
  createdAt: '2026-12-18T03:20:00Z',
  gatewayStatus: 'SETTLED',
};
const createdRefund = { ...settledRefund, status: 'Created', gatewayStatus: 'RECEIVED' };

/** a single-source PayNow Pieces withdrawal in the given states */
function payNow(
  status: string,
  legStatus: string,
  over: Partial<WithdrawalLegRes> = {},
  principal: Record<string, unknown> = {},
) {
  return sampleWithdrawal(
    samplePrincipal(
      WID.singlePayNow,
      { source: SOURCE_REF.payNow, status: { status }, ...principal },
      { gross: 50, phone: '+65-91234567' },
    ),
    [
      samplePayNowLeg({
        status: legStatus as WithdrawalLegRes['status'],
        gross: 50,
        fee: 2,
        net: 48,
        slices: [{ lotId: 'l1', amount: 50, source: 'PayNow', pieceCreatedAt: '2026-11-02T10:00:00Z' }],
        ...over,
      }),
    ],
  );
}

/** a single-source card Pieces withdrawal */
function card(
  status: string,
  legStatus: string,
  over: Partial<WithdrawalLegRes> = {},
  principal: Record<string, unknown> = {},
) {
  return sampleWithdrawal(
    samplePrincipal(
      WID.singleCard,
      { source: SOURCE_REF.visa, status: { status }, ...principal },
      { gross: 30, phone: null },
    ),
    [
      sampleCardLeg({
        status: legStatus as WithdrawalLegRes['status'],
        gross: 30,
        fee: 1.2,
        net: 28.8,
        slices: [{ lotId: 'l2', amount: 30, source: 'Card', pieceCreatedAt: '2026-10-01T09:30:00Z' }],
        ...over,
      }),
    ],
  );
}

const returnedLeg = (over: Partial<WithdrawalLegRes> = {}): Partial<WithdrawalLegRes> => ({
  fee: 0,
  net: 30,
  definitivelyFailed: true,
  executable: false,
  refund: { ...createdRefund, status: 'Failed', gatewayStatus: 'FAILED', amount: 30 },
  ...over,
});

const legacy = (method: 'PayNow' | 'CardRefund', status: string, extra: Record<string, unknown> = {}): WithdrawalRes =>
  ({
    principal: {
      id: 'c0ffee00-0000-4000-8000-0000000000aa',
      createAt: REQUESTED_AT,
      status: { status },
      record: { amount: 50, method, payNowNumber: method === 'PayNow' ? '91234567' : null },
      complete: status === 'Completed' ? { completedAt: '2026-12-18T04:00:00Z', note: null, receipt: null } : null,
      payout: null,
      payoutReceipt: null,
      flow: 'Legacy',
      ...extra,
    },
    user: { id: 'u1', username: 'sample.user', email: 'sample.user@example.com' },
    wallet: { id: 'w1' },
    refunds: [],
    legs: [],
  }) as unknown as WithdrawalRes;

describe('PayNow (Pieces, single source)', () => {
  it('Pending: only "Requested" is done, nothing is moving', () => {
    const v = buildStatusView(payNow('Pending', 'Pending'));
    expect(v.rail).toBe('paynow');
    expect(v.outcome).toBe('pending');
    expect(ids(v)).toEqual(['requested', 'approved', 'sending', 'paid']);
    expect(states(v)).toEqual(['done', 'todo', 'todo', 'todo']);
    expect(v.live).toBe(false);
    expect(v.line).toBe('waiting');
    expect(v.steps[0].at).toBe(REQUESTED_AT);
    expect(v.receiptPending).toBe(true);
  });

  it('Processing: approved, sending now, live "Updating automatically"', () => {
    const v = buildStatusView(payNow('Processing', 'Processing'));
    expect(v.outcome).toBe('inFlight');
    expect(v.title.key).toBe('withdrawals.timeline.title.inFlight.paynow');
    expect(states(v)).toEqual(['done', 'done', 'now', 'todo']);
    expect(v.live).toBe(true);
    expect(v.line).toBe('live');
    expect(v.steps[2].detail?.text?.to).toBe('TAN AH KOW · +65 9123 4567');
    expect(v.receiptPending).toBe(true);
    expect(v.receipts).toEqual([]);
  });

  it('Processing with the gateway waiting for approval still reads "sending" to the customer', () => {
    const v = buildStatusView(
      payNow('Processing', 'Processing', {
        payout: { ...failedPayout, gatewayStatus: 'IN_APPROVAL', lastError: null },
      }),
    );
    expect(states(v)).toEqual(['done', 'done', 'now', 'todo']);
  });

  it('Completed: every step done, paid time from the leg, receipt link, no live line', () => {
    const v = buildStatusView(
      payNow('Completed', 'Completed', {
        completedAt: '2026-12-19T01:47:00Z',
        payout: paidPayout,
        receipt: { key: 'r', url: 'https://example.com/r.pdf' },
      }),
    );
    expect(v.outcome).toBe('paid');
    expect(states(v)).toEqual(['done', 'done', 'done', 'done']);
    expect(v.steps[3].at).toBe('2026-12-19T01:47:00Z');
    expect(v.live).toBe(false);
    expect(v.line).toBe('done');
    expect(v.receipts).toEqual(['https://example.com/r.pdf']);
    expect(v.receiptPending).toBe(false);
    expect(v.withdrawByPayNow).toBeNull();
  });

  it('a late bank rejection after "paid" never shows a receipt', () => {
    const v = buildStatusView(
      payNow('Completed', 'Completed', {
        payout: { ...paidPayout, postSettlementFailure: true },
        receipt: { key: 'r', url: 'https://example.com/r.pdf' },
      }),
    );
    expect(v.receipts).toEqual([]);
  });

  it('after a failover every paid PayNow leg has its own receipt', () => {
    const w = WITHDRAWALS[WID.completed]();
    const v = buildStatusView(w);
    expect(v.receipts).toEqual(['https://example.com/receipt.pdf']);
    const two = WITHDRAWALS[WID.failover]();
    two.legs!.push({
      ...two.legs![1],
      id: 'dddddddd-0000-4000-8000-0000000000e2',
      receipt: { key: 'r2', url: 'https://example.com/r2.pdf' },
    });
    expect(buildStatusView(two).receipts).toEqual([
      'https://example.com/receipt-first.pdf',
      'https://example.com/r2.pdf',
    ]);
  });

  it('parked for a person: a calm "checking" step, nothing to do, not live', () => {
    const v = buildStatusView(
      payNow('RequireManualIntervention', 'Failed', { definitivelyFailed: false }, { manualReason: 'payout_unknown' }),
    );
    expect(v.outcome).toBe('review');
    expect(v.tone).toBe('warn');
    expect(states(v)).toEqual(['done', 'done', 'warn', 'todo']);
    expect(v.line).toBe('checking');
    expect(v.live).toBe(false);
  });

  it('parked for missing PayNow details: asks for the details', () => {
    const w = payNow(
      'RequireManualIntervention',
      'Pending',
      {},
      { manualReason: 'paynow_details_required', payNowFullName: null, payNowPhone: null },
    );
    const v = buildStatusView(w);
    expect(v.outcome).toBe('needsDetails');
    expect(ids(v)).toEqual(['requested', 'details', 'sending', 'paid']);
    expect(states(v)).toEqual(['done', 'now', 'todo', 'todo']);
    expect(v.line).toBe('details');
  });

  it('Rejected and Cancelled stop at "Requested" and say the money is back in the wallet', () => {
    for (const [status, outcome] of [
      ['Rejected', 'rejected'],
      ['Cancel', 'cancelled'],
    ] as const) {
      const v = buildStatusView(payNow(status, 'Cancelled'));
      expect(v.outcome).toBe(outcome);
      expect(ids(v)).toEqual(['requested', outcome, 'wallet']);
      expect(states(v)).toEqual(['done', 'stop', 'back']);
      expect(v.steps[2].detail?.money).toEqual({ amount: 50 });
      expect(v.live).toBe(false);
      expect(v.line).toBe('wallet');
      expect(v.hero).toBe(50);
      expect(v.rows.map(r => r.label)).toEqual([
        'withdrawals.timeline.rows.withdrawn',
        'withdrawals.timeline.rows.fee',
        'withdrawals.timeline.rows.backInWallet',
      ]);
      expect(v.rows[1].textKey).toBe('withdrawals.timeline.rows.notCharged');
      expect(v.receiptPending).toBe(false);
    }
  });

  it('shows gross, fee and net straight from the legs', () => {
    const v = buildStatusView(payNow('Processing', 'Processing'));
    expect(v.hero).toBe(48);
    expect(v.rows.map(r => [r.label.split('.').pop(), r.money, r.negative, r.total])).toEqual([
      ['withdrawn', 50, false, false],
      ['fee', 2, true, false],
      ['youReceive', 48, false, true],
    ]);
  });

  it('a fee-absorbed PayNow leg counts as fee, not as money out', () => {
    const w = sampleWithdrawal(
      samplePrincipal(WID.payNowOnly, { status: { status: 'Processing' } }, { gross: 26.5, phone: '+65-91234567' }),
      [
        samplePayNowLeg({ status: 'Processing', gross: 26, fee: 1.15, net: 24.85 }),
        samplePayNowLeg({
          id: 'dddddddd-0000-4000-8000-0000000000e9',
          status: 'Skipped',
          absorbedByFee: true,
          gross: 0.5,
          fee: 0.5,
          net: 0,
          executable: false,
          slices: [{ lotId: 'l3', amount: 0.5, source: 'PayNow', pieceCreatedAt: '2026-11-03T10:00:00Z' }],
        }),
      ],
    );
    const v = buildStatusView(w);
    expect(v.rows.map(r => r.money)).toEqual([26.5, 1.65, 24.85]);
  });

  it('inconsistent legs never invent a net: only "Withdrawn" is shown', () => {
    const w = payNow('Processing', 'Processing', { net: 40 });
    const v = buildStatusView(w);
    expect(v.rows).toHaveLength(1);
    expect(v.hero).toBe(50);
  });
});

describe('card refund (Pieces, single source)', () => {
  it('Pending: sent / back are todo', () => {
    const v = buildStatusView(card('Pending', 'Pending'));
    expect(v.rail).toBe('card');
    expect(ids(v)).toEqual(['requested', 'sent', 'back']);
    expect(states(v)).toEqual(['done', 'todo', 'todo']);
    expect(v.outcome).toBe('pending');
    expect(v.receiptPending).toBe(false);
  });

  it('Processing before the refund exists: "sending the refund" is the live step', () => {
    const v = buildStatusView(card('Processing', 'Processing'));
    expect(v.outcome).toBe('inFlight');
    expect(states(v)).toEqual(['done', 'now', 'todo']);
    expect(v.title.key).toBe('withdrawals.timeline.title.inFlight.card');
    expect(v.live).toBe(true);
  });

  it('Processing with the refund sent: refund sent done (with card + time), back on card now', () => {
    const v = buildStatusView(card('Processing', 'Processing', { refund: createdRefund }));
    expect(states(v)).toEqual(['done', 'done', 'now']);
    expect(v.steps[1].at).toBe('2026-12-18T03:20:00Z');
    expect(v.steps[1].detail?.text?.card).toBe('Visa •••• 4242');
    expect(v.steps[2].detail?.key).toBe('withdrawals.timeline.detail.cardDays');
    expect(v.steps[2].detail?.text).toEqual({ max: '15' });
    expect(v.hero).toBe(28.8);
    expect(v.line).toBe('live');
  });

  it('Completed: refunded, "on your statement as AIRWALLEX" step done, no receipt', () => {
    const v = buildStatusView(
      card(
        'Completed',
        'Completed',
        { refund: settledRefund, completedAt: '2026-12-19T00:30:00Z' },
        { complete: { completedAt: '2026-12-19T00:31:00Z', note: null, receipt: null } },
      ),
    );
    expect(v.outcome).toBe('refunded');
    expect(states(v)).toEqual(['done', 'done', 'done']);
    expect(v.steps[2].detail?.key).toBe('withdrawals.timeline.detail.cardDaysDone');
    expect(v.steps[2].at).toBe('2026-12-19T00:31:00Z');
    expect(v.receipts).toEqual([]);
    expect(v.receiptPending).toBe(false);
    expect(v.line).toBe('done');
  });

  it('card refused, money back in the wallet: fee refunded, Withdraw by PayNow with the full amount', () => {
    // zinc rolls "every leg went back to the wallet" up as Rejected (FeeRetained = 0), not Completed
    const v = buildStatusView(card('Rejected', 'ReturnedToWallet', returnedLeg()));
    expect(v.outcome).toBe('refused');
    expect(v.tone).toBe('bad');
    expect(ids(v)).toEqual(['requested', 'sent', 'refused', 'wallet']);
    expect(states(v)).toEqual(['done', 'done', 'fail', 'back']);
    expect(v.steps[3].title.key).toBe('withdrawals.timeline.step.feeRefundedBack');
    expect(v.steps[3].detail?.money).toEqual({ amount: 30 });
    expect(v.hero).toBe(30);
    expect(v.rows[1].textKey).toBe('withdrawals.timeline.rows.refunded');
    expect(v.rows[2]).toMatchObject({ money: 30, total: true });
    expect(v.withdrawByPayNow).toBe(30);
    expect(v.line).toBe('choice');
    expect(v.live).toBe(false);
  });

  it('a refused card whose fee was kept (fair-share) does not claim "fee refunded"', () => {
    const v = buildStatusView(card('Rejected', 'ReturnedToWallet', returnedLeg({ feeRetained: 1 })));
    expect(v.steps[3].title.key).toBe('withdrawals.timeline.step.backInWallet');
    expect(v.steps[3].detail?.money).toEqual({ amount: 29 });
    expect(v.withdrawByPayNow).toBe(29);
    expect(v.rows[1]).toMatchObject({ money: 1, negative: true });
    expect(v.rows[2].money).toBe(29);
  });

  it('refused but not yet back: "putting your money back", still live while a leg is Processing, no button', () => {
    const v = buildStatusView(
      card(
        'Processing',
        'Failed',
        { definitivelyFailed: true, refund: { ...createdRefund, status: 'Failed' } },
        { manualReason: 'card_refund_returning' },
      ),
    );
    expect(v.outcome).toBe('returning');
    expect(states(v)).toEqual(['done', 'done', 'fail', 'now']);
    expect(v.withdrawByPayNow).toBeNull();
    expect(v.live).toBe(true);
    expect(v.line).toBe('live');
  });

  it('a stuck return (parked for a person, who may mark it paid instead) promises nothing: review', () => {
    const v = buildStatusView(
      card(
        'RequireManualIntervention',
        'Failed',
        { definitivelyFailed: true },
        { manualReason: 'card_refund_return_stuck' },
      ),
    );
    expect(v.outcome).toBe('review');
    expect(v.live).toBe(false);
    expect(v.line).toBe('checking');
    expect(ids(v)).not.toContain('wallet');
    expect(v.withdrawByPayNow).toBeNull();
  });

  it('one card refunded, one refused: partial, with net on the card and the rest in the wallet', () => {
    const v = buildStatusView(WITHDRAWALS[WID.singleReturned]());
    expect(v.outcome).toBe('partial');
    expect(ids(v)).toEqual(['requested', 'sent', 'back', 'refused', 'wallet']);
    expect(states(v)).toEqual(['done', 'done', 'done', 'fail', 'back']);
    expect(v.withdrawByPayNow).toBe(10);
    expect(v.rows.map(r => [r.label.split('.').pop(), r.money])).toEqual([
      ['withdrawn', 30],
      ['fee', 0.75],
      ['backInWallet', 10],
      ['youReceive', 19.25],
    ]);
    expect(v.hero).toBe(19.25);
  });

  it('Rejected / Cancelled', () => {
    expect(buildStatusView(card('Rejected', 'Cancelled')).outcome).toBe('rejected');
    expect(buildStatusView(card('Cancel', 'Cancelled')).outcome).toBe('cancelled');
    expect(states(buildStatusView(card('Rejected', 'Cancelled')))).toEqual(['done', 'stop', 'back']);
  });

  it('parked without a refusal: a calm "checking" step', () => {
    const v = buildStatusView(
      card('RequireManualIntervention', 'Processing', { refund: createdRefund }, { manualReason: 'payout_unknown' }),
    );
    expect(v.outcome).toBe('review');
    expect(states(v)).toEqual(['done', 'done', 'warn']);
  });

  it('leaves out the card line when the card is unknown', () => {
    const v = buildStatusView(
      card(
        'Processing',
        'Processing',
        { refund: createdRefund, card: null },
        { source: { key: 'intent:pi_1', kind: 'card', card: null } },
      ),
    );
    expect(v.steps[1].detail).toBeNull();
  });
});

describe('older Pieces withdrawals (card + PayNow, no single source)', () => {
  it('shows one step per live leg', () => {
    const v = buildStatusView(WITHDRAWALS[WID.mixed]());
    expect(v.rail).toBe('mixed');
    expect(ids(v)[0]).toBe('requested');
    expect(v.steps).toHaveLength(3);
    expect(states(v)).toEqual(['done', 'todo', 'todo']);
    expect(v.outcome).toBe('pending');
  });

  it('Completed: all done, receipt for the PayNow leg only', () => {
    const v = buildStatusView(WITHDRAWALS[WID.completed]());
    expect(v.outcome).toBe('completed');
    expect(states(v)).toEqual(['done', 'done', 'done']);
    expect(v.receipts).toEqual(['https://example.com/receipt.pdf']);
  });

  it('a retired (switched) card leg is not a step; the rail becomes PayNow', () => {
    const v = buildStatusView(WITHDRAWALS[WID.detailsRequired]());
    expect(v.rail).toBe('paynow');
    expect(v.outcome).toBe('needsDetails');
  });

  it('Rejected shows the shared ended timeline', () => {
    const w = WITHDRAWALS[WID.mixed]();
    w.principal.status = { status: 'Rejected' } as never;
    expect(ids(buildStatusView(w))).toEqual(['requested', 'rejected', 'wallet']);
  });
});

describe('legacy withdrawals (derived from the principal)', () => {
  it.each([
    ['Pending', 'pending', ['done', 'todo', 'todo', 'todo']],
    ['Processing', 'inFlight', ['done', 'done', 'now', 'todo']],
    ['Completed', 'paid', ['done', 'done', 'done', 'done']],
    ['RequireManualIntervention', 'review', ['done', 'done', 'warn', 'todo']],
  ])('PayNow %s', (status, outcome, expected) => {
    const v = buildStatusView(legacy('PayNow', status));
    expect(v.rail).toBe('paynow');
    expect(v.outcome).toBe(outcome);
    expect(states(v)).toEqual(expected);
  });

  it.each([
    ['Pending', 'pending', ['done', 'todo', 'todo']],
    ['Processing', 'inFlight', ['done', 'now', 'todo']],
    ['Completed', 'refunded', ['done', 'done', 'done']],
    ['RequireManualIntervention', 'review', ['done', 'todo', 'warn']],
  ])('card refund %s', (status, outcome, expected) => {
    const v = buildStatusView(legacy('CardRefund', status));
    expect(v.rail).toBe('card');
    expect(v.outcome).toBe(outcome);
    expect(states(v)).toEqual(expected);
  });

  it('Cancel and Rejected, PayNow or card', () => {
    for (const method of ['PayNow', 'CardRefund'] as const) {
      expect(buildStatusView(legacy(method, 'Cancel')).outcome).toBe('cancelled');
      expect(buildStatusView(legacy(method, 'Rejected')).outcome).toBe('rejected');
    }
  });

  it('a card refund slice that was created moves "Refund sent" to done', () => {
    const w = legacy('CardRefund', 'Processing');
    w.refunds = [
      { ...createdRefund, amount: 20 },
      { ...createdRefund, amount: 10, createdAt: '2026-12-18T03:19:00Z' },
    ] as never;
    const v = buildStatusView(w);
    expect(states(v)).toEqual(['done', 'done', 'now']);
    expect(v.steps[1].at).toBe('2026-12-18T03:19:00Z');
  });

  it('the fee is not known before approval: only the amount is shown', () => {
    const v = buildStatusView(legacy('PayNow', 'Pending'));
    expect(v.rows).toHaveLength(1);
    expect(v.hero).toBe(50);
  });

  it('once approved the payout fee gives the net (banker rounding as zinc)', () => {
    const v = buildStatusView(legacy('PayNow', 'Processing', { payout: { fee: 2, reconcileAttempts: 0 } }));
    expect(v.hero).toBe(48);
    expect(v.rows.map(r => r.money)).toEqual([50, 2, 48]);
    expect(v.rows[1].negative).toBe(true);
  });

  it('shows the number the customer typed, formatted, and the legacy receipt when there is one', () => {
    const v = buildStatusView(
      legacy('PayNow', 'Completed', {
        payout: { fee: 2, reconcileAttempts: 0, gatewayStatus: 'PAID' },
        payoutReceipt: { key: 'k', url: 'https://example.com/legacy.pdf' },
      }),
    );
    expect(v.steps[3].detail?.text?.to).toBe('+65 9123 4567');
    expect(v.receipts).toEqual(['https://example.com/legacy.pdf']);
  });

  it('a legacy PayNow payout that failed after paying shows no receipt', () => {
    const v = buildStatusView(
      legacy('PayNow', 'Completed', {
        payout: { fee: 2, reconcileAttempts: 0, postSettlementFailure: true },
        payoutReceipt: { key: 'k', url: 'https://example.com/legacy.pdf' },
      }),
    );
    expect(v.receipts).toEqual([]);
  });

  it('polling flag follows the existing in-flight rule', () => {
    for (const [status, live] of [
      ['Pending', false],
      ['Processing', true],
      ['RequireManualIntervention', false],
      ['Completed', false],
      ['Cancel', false],
      ['Rejected', false],
    ] as const) {
      expect(buildStatusView(legacy('PayNow', status)).live).toBe(live);
    }
  });
});

describe('every principal status is covered', () => {
  const all = ['Pending', 'Processing', 'Completed', 'Cancel', 'Rejected', 'RequireManualIntervention'];
  it.each(all)('%s never throws and always yields a requested step first', status => {
    for (const w of [
      payNow(status, 'Pending'),
      card(status, 'Pending'),
      legacy('PayNow', status),
      legacy('CardRefund', status),
    ]) {
      const v = buildStatusView(w);
      expect(v.steps[0]).toMatchObject({ id: 'requested', state: 'done', at: REQUESTED_AT });
      expect(v.steps.length).toBeGreaterThanOrEqual(3);
    }
  });

  it('an unknown status is never shown as progress', () => {
    const v = buildStatusView(legacy('PayNow', 'SomethingNew'));
    expect(v.outcome).toBe('review');
    expect(states(v)).not.toContain('now');
  });

  it('terminal withdrawals are never live; in-flight ones are', () => {
    expect(buildStatusView(payNow('Completed', 'Completed')).live).toBe(false);
    expect(buildStatusView(payNow('Processing', 'Processing')).live).toBe(true);
  });
});

describe('customer redaction', () => {
  it('nothing in the view carries admin diagnostics, errors, transfer ids or gateway words', () => {
    const w = payNow(
      'RequireManualIntervention',
      'Failed',
      { payout: failedPayout, definitivelyFailed: true },
      { manualReason: 'payout_unknown' },
    );
    const json = JSON.stringify(buildStatusView(w));
    for (const secret of ['ADMIN-ONLY', 'tr_sample_1', 'beneficiary bank', 'lastError', 'gatewayStatus', 'FAILED']) {
      expect(json).not.toContain(secret);
    }
    const c = card('Processing', 'Failed', {
      refund: { ...createdRefund, lastError: 'ADMIN-ONLY: scheme declined', acquirerReferenceNumber: 'ARN123' },
    });
    const cj = JSON.stringify(buildStatusView(c));
    expect(cj).not.toContain('ADMIN-ONLY');
    expect(cj).not.toContain('ARN123');
  });
});

describe('formatPhone', () => {
  it('formats a Singapore mobile', () => {
    expect(formatPhone('+65-91234567')).toBe('+65 9123 4567');
    expect(formatPhone('91234567')).toBe('+65 9123 4567');
    expect(formatPhone('+65 9123 4567')).toBe('+65 9123 4567');
  });
  it('shows anything else as given, and nothing for nothing', () => {
    expect(formatPhone('12345')).toBe('12345');
    expect(formatPhone(null)).toBe('');
    expect(formatPhone('  ')).toBe('');
  });
});

describe('review fixes: a refusal is only promised when zinc says the money goes back', () => {
  it('returning: no "Back in your wallet S$0.00" and no fee claim; the amount is the withdrawn one', () => {
    const v = buildStatusView(
      card(
        'Processing',
        'Failed',
        { definitivelyFailed: true, refund: { ...createdRefund, status: 'Failed' } },
        { manualReason: 'card_refund_returning' },
      ),
    );
    expect(v.outcome).toBe('returning');
    expect(v.hero).toBe(30);
    expect(v.rows.map(r => [r.label.split('.').pop(), r.money, r.textKey?.split('.').pop() ?? null])).toEqual([
      ['withdrawn', 30, null],
      ['backInWallet', null, 'onItsWay'],
    ]);
    expect(v.withdrawByPayNow).toBeNull();
  });

  it('an older mixed withdrawal with a failed card leg is parked for a person, never "returning to the wallet"', () => {
    const v = buildStatusView(WITHDRAWALS[WID.cardFailed]());
    expect(v.rail).toBe('mixed');
    expect(v.outcome).toBe('review');
    expect(JSON.stringify(v)).not.toContain('Card refused');
    const w = WITHDRAWALS[WID.cardFailed]();
    w.principal.status = { status: 'Processing' } as never;
    expect(buildStatusView(w).outcome).not.toBe('returning');
  });

  it('a single-source failed leg that is not confirmed as returning is "review" or in flight, not a refusal', () => {
    const failedLeg = {
      status: 'Failed' as const,
      definitivelyFailed: false,
      refund: { ...createdRefund, status: 'Created' },
    };
    expect(
      buildStatusView(card('RequireManualIntervention', 'Failed', failedLeg, { manualReason: 'payout_unknown' }))
        .outcome,
    ).toBe('review');
    expect(
      buildStatusView(
        card('RequireManualIntervention', 'Failed', failedLeg, { manualReason: 'manual_resolution_claimed' }),
      ).outcome,
    ).toBe('review');
    expect(buildStatusView(card('Processing', 'Failed', failedLeg)).outcome).toBe('inFlight');
  });

  it('returned money whose amounts do not add up promises nothing: no button, no wallet total', () => {
    const w = card('Completed', 'ReturnedToWallet', returnedLeg(), {});
    w.principal.record.amount = 0;
    const v = buildStatusView(w);
    expect(v.outcome).toBe('review');
    expect(v.withdrawByPayNow).toBeNull();
    const partial = WITHDRAWALS[WID.singleReturned]();
    partial.principal.record.amount = 20;
    const p = buildStatusView(partial);
    expect(p.withdrawByPayNow).toBeNull();
    expect(p.outcome).toBe('review');
  });

  it('asking for PayNow details wins over "Updating automatically"', () => {
    const w = payNow('RequireManualIntervention', 'Processing', {}, { manualReason: 'paynow_details_required' });
    const v = buildStatusView(w);
    expect(v.outcome).toBe('needsDetails');
    expect(v.line).toBe('details');
  });
});

describe('review fixes: what zinc really sends', () => {
  it('Rejected with every leg returned is the refused card; a plain admin rejection stays rejected', () => {
    expect(buildStatusView(card('Rejected', 'ReturnedToWallet', returnedLeg())).outcome).toBe('refused');
    expect(buildStatusView(card('Rejected', 'Cancelled')).outcome).toBe('rejected');
    // not every leg went back: an admin rejection
    const mixed = WITHDRAWALS[WID.singleReturned]();
    mixed.principal.status = { status: 'Rejected' } as never;
    expect(buildStatusView(mixed).outcome).toBe('rejected');
  });

  it('Rejected + returned whose amounts do not add up promises nothing', () => {
    const w = card('Rejected', 'ReturnedToWallet', returnedLeg());
    w.principal.record.amount = 0;
    const v = buildStatusView(w);
    expect(v.outcome).toBe('review');
    expect(v.withdrawByPayNow).toBeNull();
  });

  it('only Processing + card_refund_returning is "returning"; the same reason on another status is not', () => {
    const failed = { definitivelyFailed: true, refund: { ...createdRefund, status: 'Failed' } };
    const processing = card('Processing', 'Failed', failed, { manualReason: 'card_refund_returning' });
    expect(buildStatusView(processing).outcome).toBe('returning');
    const parked = card('RequireManualIntervention', 'Failed', failed, { manualReason: 'card_refund_returning' });
    expect(buildStatusView(parked).outcome).toBe('review');
  });

  it('the card "Back on your card" done step keeps the bank-dependent 15-day caveat', () => {
    const v = buildStatusView(
      card(
        'Completed',
        'Completed',
        { refund: settledRefund, completedAt: '2026-12-19T00:30:00Z' },
        { complete: { completedAt: '2026-12-19T00:31:00Z', note: null, receipt: null } },
      ),
    );
    expect(v.steps[2].state).toBe('done');
    expect(v.steps[2].detail?.key).toBe('withdrawals.timeline.detail.cardDaysDone');
    expect(v.steps[2].detail?.text).toEqual({ max: '15' });
  });
});

describe('review fixes: a SwitchedToPayNow leg keeps its fee', () => {
  /** a card leg (30, fee 1.20) that failed and moved to PayNow: its 28.80 net is now a PayNow leg */
  function switched(status: string, over: Partial<WithdrawalLegRes> = {}): WithdrawalRes {
    return sampleWithdrawal(
      samplePrincipal(WID.singlePayNow, { status: { status } }, { gross: 30, phone: '+65-91234567' }),
      [
        sampleCardLeg({
          status: 'SwitchedToPayNow',
          gross: 30,
          fee: 1.2,
          net: 28.8,
          executable: false,
          slices: [{ lotId: 'l2', amount: 1.2, source: 'Card', pieceCreatedAt: '2026-10-01T09:30:00Z' }],
          ...over,
        }),
        samplePayNowLeg({
          status: status === 'Completed' ? 'Completed' : 'Processing',
          gross: 28.8,
          fee: 0,
          net: 28.8,
          slices: [{ lotId: 'l2', amount: 28.8, source: 'PayNow', pieceCreatedAt: '2026-10-01T09:30:00Z' }],
        }),
      ],
    );
  }

  it('the totals add up (gross = switched fee + PayNow net): consistent rows, net as the big number', () => {
    const v = buildStatusView(switched('Completed'));
    expect(v.rows.map(r => [r.label.split('.').pop(), r.money])).toEqual([
      ['withdrawn', 30],
      ['fee', 1.2],
      ['youReceive', 28.8],
    ]);
    expect(v.hero).toBe(28.8);
    expect(v.outcome).not.toBe('review');
  });

  it('still moving: the hero is the net, not the gross', () => {
    const v = buildStatusView(switched('Processing'));
    expect(v.hero).toBe(28.8);
  });

  it('when the legs do not add up the gross is never shown as received', () => {
    // the switched leg lost its fee: 30 != 28.8 + 0
    const v = buildStatusView(switched('Completed', { fee: 0 }));
    expect(v.outcome).toBe('review');
    expect(v.rows.map(r => r.label.split('.').pop())).toEqual(['withdrawn']);
    expect(v.rows.some(r => r.label.endsWith('youReceive'))).toBe(false);
  });
});
