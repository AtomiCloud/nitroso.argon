import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { get } from 'svelte/store';
import type { WithdrawalQuoteRes } from '$lib/api/core/data-contracts';
import { FEE_SPEC, LOT, SCENARIOS, PIECES } from '$lib/api/pieces-mock/fixtures';
import { computeQuote } from '$lib/api/pieces-mock/server';
import {
  buildCreateReq,
  classifyCreateError,
  confirmBlocker,
  createQuoteController,
  quoteExpired,
  quoteView,
  type QuoteOutcome,
  type QuoteState,
} from './quote';

const RID = '33333333-3333-4333-8333-333333333333';
const T = (c: string) => `https://api.example.test/problems/${c}`;

/** The worked example from the contract doc: 20 card + 26 PayNow, 2.5% fee all off the PayNow leg. */
const CONTRACT_QUOTE: WithdrawalQuoteRes = {
  quoteHash: 'b64url-sha256',
  expiresAt: '2026-12-18T03:22:44Z',
  syncedAt: '2026-12-18T03:12:44Z',
  verified: true,
  feeSpec: FEE_SPEC,
  cardLegs: [
    {
      lotId: LOT.card,
      card: { brand: 'visa', last4: '4242' },
      pieceCreatedAt: '2026-10-01T09:30:00Z',
      gross: 20,
      fee: 0,
      net: 20,
      absorbedByFee: false,
      verified: true,
    },
  ],
  payNowLeg: {
    gross: 26,
    fee: 1.15,
    net: 24.85,
    absorbedByFee: false,
    parts: [{ lotId: LOT.payNow, amount: 26, reason: 'paynow_deposit' }],
  },
  totalGross: 46,
  totalFee: 1.15,
  totalNet: 44.85,
  needsPayNowDetails: true,
};

describe('quote panel display (numbers come straight from the quote)', () => {
  it('shows the contract example unchanged', () => {
    const v = quoteView(CONTRACT_QUOTE);
    expect(v.cardLines).toEqual([
      { lotId: LOT.card, label: 'Visa •••• 4242', gross: 20, fee: 0, net: 20, absorbedByFee: false },
    ]);
    expect(v.payNowLine).toMatchObject({ gross: 26, fee: 1.15, net: 24.85, absorbedByFee: false });
    expect(v.totalFee).toBe(1.15);
    expect(v.totalNet).toBe(44.85);
    expect(v.needsPayNowDetails).toBe(true);
  });

  it('does not recompute totals: an inconsistent quote is displayed as the server sent it', () => {
    const odd = { ...CONTRACT_QUOTE, totalNet: 12.34, totalFee: 9.99 };
    const v = quoteView(odd);
    expect(v.totalNet).toBe(12.34);
    expect(v.totalFee).toBe(9.99);
  });

  it('card-only quote has no PayNow line and needs no PayNow details', () => {
    const r = computeQuote({
      pieces: SCENARIOS.cardOnly.pieces,
      feeSpec: FEE_SPEC,
      picks: [{ lotId: LOT.card, amount: 30 }],
      verified: true,
    });
    if (!('quote' in r)) throw new Error('no quote');
    const v = quoteView(r.quote);
    expect(v.payNowLine).toBeNull();
    expect(v.needsPayNowDetails).toBe(false);
    expect(v.cardLines).toHaveLength(1);
  });

  it('PayNow-only quote has no card lines', () => {
    const r = computeQuote({
      pieces: SCENARIOS.payNowOnly.pieces,
      feeSpec: FEE_SPEC,
      picks: [{ lotId: LOT.payNow, amount: 26 }],
      verified: true,
    });
    if (!('quote' in r)) throw new Error('no quote');
    const v = quoteView(r.quote);
    expect(v.cardLines).toEqual([]);
    expect(v.payNowLine).toMatchObject({ gross: 26, fee: 0.65, net: 25.35 });
    expect(v.needsPayNowDetails).toBe(true);
  });

  it('mixed: card + PayNow (fee comes off the PayNow leg first)', () => {
    const r = computeQuote({
      pieces: SCENARIOS.mixed.pieces,
      feeSpec: FEE_SPEC,
      picks: [
        { lotId: LOT.card, amount: 20 },
        { lotId: LOT.payNow, amount: 26 },
      ],
      verified: true,
    });
    if (!('quote' in r)) throw new Error('no quote');
    expect(r.quote.payNowLeg).toMatchObject({ gross: 26, fee: 1.15, net: 24.85 });
    expect(r.quote.cardLegs[0]).toMatchObject({ gross: 20, fee: 0, net: 20 });
    expect(r.quote.totalNet).toBe(44.85);
  });

  it('fee bigger than the PayNow leg: the PayNow leg is absorbed and the rest comes off the card', () => {
    const s = SCENARIOS.feeBiggerThanPayNow;
    const r = computeQuote({
      pieces: s.pieces,
      feeSpec: s.feeSpec,
      picks: [
        { lotId: LOT.card, amount: 10 },
        { lotId: LOT.tiny, amount: 0.02 },
      ],
      verified: true,
    });
    if (!('quote' in r)) throw new Error('no quote');
    expect(r.quote.payNowLeg).toMatchObject({ gross: 0.02, fee: 0.02, net: 0, absorbedByFee: true });
    expect(r.quote.cardLegs[0]).toMatchObject({ gross: 10, fee: 0.98, net: 9.02, absorbedByFee: false });
    expect(r.quote.needsPayNowDetails).toBe(false);
    const v = quoteView(r.quote);
    expect(v.payNowLine?.absorbedByFee).toBe(true);
    expect(v.totalFee).toBe(1);
  });

  it('absorbedByFee card leg: the whole leg is eaten, nothing is sent', () => {
    const only = computeQuote({
      pieces: SCENARIOS.cardOnly.pieces,
      feeSpec: { percentage: 0, flatAmount: 5, cap: null },
      picks: [
        { lotId: LOT.card, amount: 10 },
        { lotId: LOT.cardNew, amount: 3 },
      ],
      verified: true,
    });
    if (!('quote' in only)) throw new Error('no quote');
    // the fee comes off the newest piece first and swallows it whole; the rest comes off the older card
    expect(only.quote.cardLegs.find(l => l.lotId === LOT.cardNew)).toMatchObject({
      gross: 3,
      fee: 3,
      net: 0,
      absorbedByFee: true,
    });
    expect(only.quote.cardLegs.find(l => l.lotId === LOT.card)).toMatchObject({
      gross: 10,
      fee: 2,
      net: 8,
      absorbedByFee: false,
    });
    expect(quoteView(only.quote).cardLines.find(l => l.lotId === LOT.cardNew)?.absorbedByFee).toBe(true);
    // v1.9: a withdrawal the fee eats completely is never quoted
    expect(
      computeQuote({
        pieces: SCENARIOS.cardOnly.pieces,
        feeSpec: { percentage: 0, flatAmount: 5, cap: null },
        picks: [{ lotId: LOT.cardNew, amount: 3 }],
        verified: true,
      }),
    ).toEqual({ problem: 'amount_below_fee' });
  });

  it('too_old / no_refund_room pieces quote PayNow parts with their reason; promo is refused', () => {
    const s = SCENARIOS.restricted;
    const r = computeQuote({
      pieces: s.pieces,
      feeSpec: s.feeSpec,
      picks: [
        { lotId: LOT.old, amount: 40 },
        { lotId: LOT.room, amount: 30 },
      ],
      verified: true,
    });
    if (!('quote' in r)) throw new Error('no quote');
    expect(r.quote.payNowLeg?.parts.map(p => p.reason)).toEqual(['too_old', 'no_refund_room']);
    expect(r.quote.cardLegs).toHaveLength(1);
    expect(r.quote.cardLegs[0].gross).toBe(10);
    expect(quoteView(r.quote).payNowLine?.reasonKeys).toEqual([
      'withdrawals.pieces.reason.too_old',
      'withdrawals.pieces.reason.no_refund_room',
    ]);
    const promo = computeQuote({
      pieces: s.pieces,
      feeSpec: s.feeSpec,
      picks: [{ lotId: PIECES.promo.id, amount: 1 }],
      verified: true,
    });
    expect(promo).toEqual({ problem: 'piece_not_withdrawable' });
  });

  it('unverified sync is carried through for the "not yet verified" note', () => {
    const s = SCENARIOS.unverified;
    const r = computeQuote({
      pieces: s.pieces,
      feeSpec: s.feeSpec,
      picks: [{ lotId: LOT.card, amount: 10 }],
      verified: s.verified,
    });
    if (!('quote' in r)) throw new Error('no quote');
    expect(quoteView(r.quote).verified).toBe(false);
  });

  it('expiry', () => {
    expect(quoteExpired(CONTRACT_QUOTE, new Date('2026-12-18T03:22:43Z'))).toBe(false);
    expect(quoteExpired(CONTRACT_QUOTE, new Date('2026-12-18T03:22:44Z'))).toBe(true);
    expect(quoteExpired({ expiresAt: 'garbage' })).toBe(true);
  });
});

describe('createQuoteController', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  const pick = (amount: number) => [{ lotId: LOT.card, amount }];
  const ok = (hash: string): QuoteOutcome => ({ kind: 'quote', quote: { ...CONTRACT_QUOTE, quoteHash: hash } });

  it('debounces: a burst of changes costs one request, for the last picks', async () => {
    const request = vi.fn(async () => ok('h1'));
    const c = createQuoteController({ request, delayMs: 400 });
    c.update(pick(1));
    c.update(pick(2));
    c.update(pick(3));
    expect(get(c.state).status).toBe('loading');
    await vi.advanceTimersByTimeAsync(399);
    expect(request).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(2);
    expect(request).toHaveBeenCalledTimes(1);
    expect(request).toHaveBeenCalledWith(pick(3));
    const s = get(c.state);
    expect(s.status).toBe('ready');
    expect(s.status === 'ready' && s.picksKey).toBe(`${LOT.card}:300`);
  });

  it('ignores a stale response that arrives after newer picks', async () => {
    let release: (o: QuoteOutcome) => void = () => {};
    const request = vi
      .fn()
      .mockImplementationOnce(() => new Promise<QuoteOutcome>(r => (release = r)))
      .mockImplementationOnce(async () => ok('new'));
    const c = createQuoteController({ request, delayMs: 10 });
    c.update(pick(1));
    await vi.advanceTimersByTimeAsync(10);
    c.update(pick(2));
    await vi.advanceTimersByTimeAsync(10);
    release(ok('stale'));
    await vi.advanceTimersByTimeAsync(0);
    const s = get(c.state);
    expect(s.status === 'ready' && s.quote.quoteHash).toBe('new');
  });

  it('never shows an old quote while new picks are being priced; empty picks reset to idle', async () => {
    const c = createQuoteController({ request: async () => ok('a'), delayMs: 1 });
    c.update(pick(1));
    await vi.advanceTimersByTimeAsync(5);
    expect(get(c.state).status).toBe('ready');
    c.update(pick(2));
    const loading = get(c.state);
    expect(loading.status).toBe('loading');
    expect(loading.quote).toBeNull();
    c.update([]);
    expect(get(c.state).status).toBe('idle');
    await vi.advanceTimersByTimeAsync(50);
    expect(get(c.state).status).toBe('idle');
  });

  it('surfaces a problem and a thrown error as an error state; refresh retries immediately', async () => {
    const request = vi
      .fn()
      .mockResolvedValueOnce({ kind: 'problem', problem: { status: 400, type: T('amount_invalid') } })
      .mockRejectedValueOnce(new Error('boom'))
      .mockResolvedValueOnce(ok('fine'));
    const c = createQuoteController({ request, delayMs: 1 });
    c.update(pick(1));
    await vi.advanceTimersByTimeAsync(5);
    expect(get(c.state)).toMatchObject({ status: 'error', problem: { type: T('amount_invalid') } });
    c.refresh();
    await vi.advanceTimersByTimeAsync(0);
    expect(get(c.state).status).toBe('error');
    c.refresh();
    await vi.advanceTimersByTimeAsync(0);
    expect(get(c.state).status).toBe('ready');
  });

  it('adopt() puts the server-provided quote in for exactly those picks and cancels a pending request', async () => {
    const request = vi.fn(async () => ok('should-not-win'));
    const c = createQuoteController({ request, delayMs: 100 });
    c.update(pick(5));
    c.adopt(pick(5), { ...CONTRACT_QUOTE, quoteHash: 'fresh' });
    await vi.advanceTimersByTimeAsync(500);
    expect(request).not.toHaveBeenCalled();
    const s = get(c.state);
    expect(s.status === 'ready' && s.quote.quoteHash).toBe('fresh');
  });

  it('destroy() drops in-flight responses', async () => {
    let release: (o: QuoteOutcome) => void = () => {};
    const c = createQuoteController({ request: () => new Promise<QuoteOutcome>(r => (release = r)), delayMs: 1 });
    c.update(pick(1));
    await vi.advanceTimersByTimeAsync(2);
    c.destroy();
    release(ok('late'));
    await vi.advanceTimersByTimeAsync(0);
    expect(get(c.state).status).toBe('loading');
  });
});

describe('confirmBlocker', () => {
  const ready = (key: string, q = CONTRACT_QUOTE): QuoteState => ({
    status: 'ready',
    quote: q,
    picksKey: key,
    problem: null,
  });
  const base = {
    listingReady: true,
    picksKey: 'k',
    hasPickErrors: false,
    quote: ready('k'),
    detailsValid: true,
    submitting: false,
    locked: false,
    awaitingReconfirm: false,
    reconfirmed: false,
    now: new Date('2026-12-18T03:15:00Z'),
  };

  it('is clear when the quote prices exactly these picks', () => {
    expect(confirmBlocker(base)).toBeNull();
  });
  it('blocks without picks, with pick errors, or without a quote', () => {
    expect(confirmBlocker({ ...base, picksKey: '' })).toBe('noPicks');
    expect(confirmBlocker({ ...base, hasPickErrors: true })).toBe('pickErrors');
    expect(confirmBlocker({ ...base, quote: { status: 'idle', quote: null, picksKey: null, problem: null } })).toBe(
      'noQuote',
    );
    expect(confirmBlocker({ ...base, quote: { status: 'error', quote: null, picksKey: 'k', problem: {} } })).toBe(
      'noQuote',
    );
    expect(confirmBlocker({ ...base, quote: { status: 'loading', quote: null, picksKey: 'k', problem: null } })).toBe(
      'quoteLoading',
    );
  });
  it('a quote for other picks never unlocks Confirm', () => {
    expect(confirmBlocker({ ...base, quote: ready('other') })).toBe('quoteStale');
  });
  it('blocks an expired quote', () => {
    expect(confirmBlocker({ ...base, now: new Date('2026-12-18T03:30:00Z') })).toBe('quoteExpired');
  });
  it('requires valid PayNow details only when the quote needs them', () => {
    expect(confirmBlocker({ ...base, detailsValid: false })).toBe('detailsInvalid');
    const card = ready('k', { ...CONTRACT_QUOTE, needsPayNowDetails: false });
    expect(confirmBlocker({ ...base, quote: card, detailsValid: false })).toBeNull();
  });
  it('blocks while submitting or locked after an ambiguous response (locked wins)', () => {
    expect(confirmBlocker({ ...base, submitting: true })).toBe('submitting');
    expect(confirmBlocker({ ...base, locked: true, submitting: true })).toBe('locked');
  });
  it('after quote_changed the user must re-confirm the new amounts', () => {
    expect(confirmBlocker({ ...base, awaitingReconfirm: true })).toBe('needsReconfirm');
    expect(confirmBlocker({ ...base, awaitingReconfirm: true, reconfirmed: true })).toBeNull();
  });
});

describe('create request + error classification', () => {
  const picks = [{ lotId: LOT.card, amount: 20 }];
  const details = { payNowFullName: 'Tan Ah Kow', payNowPhone: '+65-91234567' };

  it('sends PayNow details only when the quote needs them', () => {
    expect(buildCreateReq(picks, CONTRACT_QUOTE, details, RID)).toEqual({
      picks,
      quoteHash: 'b64url-sha256',
      clientRequestId: RID,
      payNowFullName: 'Tan Ah Kow',
      payNowPhone: '+65-91234567',
    });
    const noNeed = buildCreateReq(picks, { ...CONTRACT_QUOTE, needsPayNowDetails: false }, details, RID);
    expect(noNeed).toEqual({ picks, quoteHash: 'b64url-sha256', clientRequestId: RID });
    expect('payNowPhone' in noNeed).toBe(false);
  });

  it('409 quote_changed → fresh quote at data.quote; without a usable quote → re-quote', () => {
    const fresh = { ...CONTRACT_QUOTE, quoteHash: 'fresh' };
    expect(classifyCreateError({ status: 409, type: T('quote_changed'), data: { quote: fresh } })).toEqual({
      kind: 'quoteChanged',
      quote: fresh,
    });
    expect(classifyCreateError({ status: 409, type: T('quote_changed') })).toEqual({ kind: 'quoteChangedNoQuote' });
    expect(classifyCreateError({ status: 409, type: T('quote_changed'), data: { quote: { quoteHash: 'x' } } })).toEqual(
      { kind: 'quoteChangedNoQuote' },
    );
  });

  it('a replacement quote is only adopted from an actual HTTP 409 quote_changed', () => {
    const fresh = { ...CONTRACT_QUOTE, quoteHash: 'fresh' };
    expect(classifyCreateError({ status: 200, type: T('quote_changed'), data: { quote: fresh } }).kind).toBe(
      'ambiguous',
    );
    expect(classifyCreateError({ status: 400, type: T('quote_changed'), data: { quote: fresh } }).kind).toBe(
      'ambiguous',
    );
    expect(classifyCreateError({ status: 409, type: T('sync_unverified'), data: { quote: fresh } }).kind).toBe(
      'rejected',
    );
  });

  it('definitive 4xx/ → rejected; everything else is ambiguous (a lost response may have created it)', () => {
    expect(classifyCreateError({ status: 400, type: T('paynow_phone_invalid') }).kind).toBe('rejected');
    expect(classifyCreateError({ status: 500 }).kind).toBe('ambiguous');
    expect(classifyCreateError({ status: 502, type: T('amount_invalid') }).kind).toBe('ambiguous');
    expect(classifyCreateError({ status: 0, detail: 'network' }).kind).toBe('ambiguous');
    expect(classifyCreateError({ status: 400 }).kind).toBe('ambiguous');
  });
});
