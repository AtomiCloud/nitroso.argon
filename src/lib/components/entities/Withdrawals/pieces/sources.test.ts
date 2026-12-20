import { describe, expect, it, vi } from 'vitest';
import { Api } from '$lib/api/core/Api';
import type { WithdrawalQuoteRes, WithdrawalRes, WithdrawalSourcesRes } from '$lib/api/core/data-contracts';
import { computeSourceQuote, createPiecesMockFetch, problemBody, type MockOptions } from '$lib/api/pieces-mock/server';
import { FEE_SPEC, PIECES, SCENARIOS, sourcesOf, type PiecesScenario } from '$lib/api/pieces-mock/fixtures';
import {
  PAYNOW_SOURCE,
  availableFromProblem,
  buildSourceCreateReq,
  checkSourceAmount,
  defaultSource,
  parseSourceQuote,
  parseSources,
  quoteMatchesRequest,
  confirmAction,
  sourceRequestKey,
  sourceRows,
} from './sources';
import { classifyCreateCall } from './create-send';
import { callPieces } from './call';
import { parsePiecesWithdrawal, isSingleSource, withdrawalSource } from './legs';

const VISA = 'card:visa-4242';
const listing = (sources: unknown[], over: Record<string, unknown> = {}) => ({
  syncedAt: '2026-12-18T03:12:44Z',
  verified: true,
  feeSpec: FEE_SPEC,
  sources,
  ...over,
});
const visaRow = {
  key: VISA,
  kind: 'card',
  card: { brand: 'visa', last4: '4242' },
  available: 30,
  verified: true,
  availableUntil: '2027-03-27T09:30:00Z',
};
const payNowRow = { key: 'paynow', kind: 'paynow', available: 26, verified: true, reasons: ['paynow_deposit'] };

const quoteFor = (source: string, amount: number, scenario: keyof typeof SCENARIOS = 'restricted') => {
  const r = computeSourceQuote({
    pieces: SCENARIOS[scenario].pieces,
    feeSpec: FEE_SPEC,
    source,
    amount,
    verified: true,
  });
  if (!('quote' in r)) throw new Error(r.problem);
  return r.quote;
};

describe('parseSources', () => {
  it('accepts the contract example (one card row + the PayNow row)', () => {
    expect(parseSources(listing([visaRow, payNowRow]))).not.toBeNull();
  });
  it('refuses duplicate keys, a PayNow row under another key, sub-cent or negative amounts, bad dates', () => {
    expect(parseSources(listing([visaRow, visaRow, payNowRow]))).toBeNull();
    expect(parseSources(listing([{ ...payNowRow, key: 'card:x' }]))).toBeNull();
    expect(parseSources(listing([{ ...visaRow, kind: 'paynow' }]))).toBeNull();
    expect(parseSources(listing([{ ...visaRow, available: 1.234 }]))).toBeNull();
    expect(parseSources(listing([{ ...visaRow, available: -1 }]))).toBeNull();
    expect(parseSources(listing([{ ...visaRow, availableUntil: 'soon' }]))).toBeNull();
    expect(parseSources(listing([{ ...visaRow, kind: 'promo' }]))).toBeNull();
    expect(parseSources(null)).toBeNull();
    expect(parseSources({ ...listing([]), sources: null })).toBeNull();
  });
});

describe('parseSources: the wallet fields (additive, all optional)', () => {
  const wallet = {
    key: 'wallet:googlepay:visa',
    kind: 'card',
    card: { brand: 'visa', last4: null as string | null },
    available: 15,
    verified: true,
    availableUntil: '2027-06-14T03:00:00Z',
    via: 'googlepay',
    topUpCount: 3,
    afterAvailableUntil: 'paynow',
    firstTopUpAt: '2026-12-19T03:00:00Z',
    lastTopUpAt: '2026-12-19T03:00:00Z',
  };
  it('accepts a wallet source (null last4, via, count, afterAvailableUntil) and keeps the fields', () => {
    const r = parseSources(listing([wallet, payNowRow]));
    expect(r).not.toBeNull();
    expect(r!.sources[0]).toMatchObject({ via: 'googlepay', topUpCount: 3, afterAvailableUntil: 'paynow' });
  });
  it('accepts an older zinc row without any of them, and explicit nulls', () => {
    expect(parseSources(listing([visaRow, payNowRow]))).not.toBeNull();
    expect(
      parseSources(listing([{ ...visaRow, via: null, topUpCount: null, afterAvailableUntil: null }, payNowRow])),
    ).not.toBeNull();
    expect(parseSources(listing([{ ...visaRow, topUpCount: 0 }, payNowRow]))).not.toBeNull();
  });
  it('refuses malformed wallet fields', () => {
    expect(parseSources(listing([{ ...wallet, via: 7 }, payNowRow]))).toBeNull();
    expect(parseSources(listing([{ ...wallet, topUpCount: -1 }, payNowRow]))).toBeNull();
    expect(parseSources(listing([{ ...wallet, topUpCount: 1.5 }, payNowRow]))).toBeNull();
    expect(parseSources(listing([{ ...wallet, topUpCount: '3' }, payNowRow]))).toBeNull();
    expect(parseSources(listing([{ ...wallet, afterAvailableUntil: {} }, payNowRow]))).toBeNull();
  });
});

describe('sourceRows', () => {
  it('card rows first (server order), then PayNow; 0 is disabled; availableUntil only on cards', () => {
    const res = parseSources(
      listing([
        payNowRow,
        visaRow,
        {
          key: 'card:mastercard-5100',
          kind: 'card',
          card: { brand: 'mastercard', last4: '5100' },
          available: 0,
          verified: true,
        },
      ]),
    ) as WithdrawalSourcesRes;
    const rows = sourceRows(res);
    expect(rows.map(r => r.key)).toEqual([VISA, 'card:mastercard-5100', 'paynow']);
    expect(rows[0]).toMatchObject({
      cardLabel: 'Visa •••• 4242',
      availableCents: 3000,
      disabled: false,
      availableUntil: '2027-03-27T09:30:00Z',
    });
    expect(rows[1].disabled).toBe(true);
    expect(rows[2]).toMatchObject({ cardLabel: null, availableUntil: null, disabled: false });
    expect(defaultSource(rows)).toBe(VISA);
    expect(defaultSource(rows.map(r => ({ ...r, disabled: true })))).toBeNull();
  });
  it('derived from pieces (mock): promo is never listed, PayNow collects too_old + no_refund_room', () => {
    const res = sourcesOf(SCENARIOS.restricted);
    expect(res.sources.map(s => s.key)).toEqual(['card:amex-0005', VISA, 'paynow']);
    const pn = res.sources.find(s => s.key === 'paynow')!;
    // old (40, too_old) + room (20, no_refund_room); promo (5) is nowhere
    expect(pn.available).toBe(60);
    expect(pn.reasons).toEqual(['too_old', 'no_refund_room']);
    expect(parseSources(res)).not.toBeNull();
  });
});

describe('checkSourceAmount', () => {
  const row = { availableCents: 3000 };
  it('up to the row, 2 decimals, more than zero', () => {
    expect(checkSourceAmount('30', row)).toEqual({ error: null, amount: 30, cents: 3000 });
    expect(checkSourceAmount('12.5', row)).toMatchObject({ error: null, amount: 12.5 });
    expect(checkSourceAmount('30.01', row).error).toBe('exceedsAvailable');
    expect(checkSourceAmount('1.234', row).error).toBe('tooManyDecimals');
    expect(checkSourceAmount('0', row).error).toBe('notPositive');
    expect(checkSourceAmount('', row).error).toBe('required');
    expect(checkSourceAmount('abc', row).error).toBe('invalid');
  });
});

describe('parseSourceQuote', () => {
  it('a quote for this source and amount', () => {
    const q = quoteFor(VISA, 20);
    expect(parseSourceQuote(q, { source: VISA, amount: 20 })).not.toBeNull();
    expect(sourceRequestKey({ source: VISA, amount: 20 })).toBe(`${VISA}#2000`);
    expect(sourceRequestKey(null)).toBe('');
  });
  it('refuses a quote for another source, another amount, the wrong rail, or with no source echoed', () => {
    const q = quoteFor(VISA, 20);
    expect(parseSourceQuote(q, { source: 'card:amex-0005', amount: 20 })).toBeNull();
    expect(parseSourceQuote(q, { source: VISA, amount: 19 })).toBeNull();
    expect(parseSourceQuote({ ...q, source: undefined }, { source: VISA, amount: 20 })).toBeNull();
    const pn = quoteFor(PAYNOW_SOURCE, 20);
    expect(parseSourceQuote(pn, { source: PAYNOW_SOURCE, amount: 20 })).not.toBeNull();
    // a PayNow quote that also carries card legs is not a PayNow-only withdrawal
    expect(
      parseSourceQuote({ ...pn, source: { key: VISA, kind: 'card', card: null } }, { source: VISA, amount: 20 }),
    ).toBeNull();
    expect(
      parseSourceQuote(
        { ...q, source: { key: PAYNOW_SOURCE, kind: 'paynow', card: null } },
        { source: PAYNOW_SOURCE, amount: 20 },
      ),
    ).toBeNull();
  });
  it('a card source can pay several card legs (one per payment), fee off the newest first', () => {
    const r = computeSourceQuote({
      pieces: [PIECES.card, { ...PIECES.cardNew, card: { brand: 'visa', last4: '4242' } }],
      feeSpec: FEE_SPEC,
      source: VISA,
      amount: 40,
      verified: true,
    });
    if (!('quote' in r)) throw new Error(r.problem);
    expect(r.quote.cardLegs.map(l => [l.gross, l.fee])).toEqual([
      [30, 0],
      [10, 1],
    ]);
    expect(parseSourceQuote(r.quote, { source: VISA, amount: 40 })).not.toBeNull();
  });
});

describe('parseSourceQuote: the quote exactly as zinc (Z8) serialises it', () => {
  // zinc WithdrawalQuoteRes, camelCase JSON: `source` is a WithdrawalSourceRes object {key, kind, card}
  const zincCardQuote: Record<string, unknown> = {
    quoteHash: 'qh-real-1',
    expiresAt: '2099-12-18T03:22:44Z',
    syncedAt: '2026-12-18T03:12:44Z',
    verified: true,
    feeSpec: { percentage: 2.5, flatAmount: 0, cap: null },
    cardLegs: [
      {
        lotId: '8c0a0000-0000-4000-8000-000000000001',
        card: { brand: 'visa', last4: '4242' },
        pieceCreatedAt: '2026-10-01T09:30:00Z',
        gross: 20.0,
        fee: 0.5,
        net: 19.5,
        absorbedByFee: false,
        verified: true,
      },
    ],
    payNowLeg: null,
    totalGross: 20.0,
    totalFee: 0.5,
    totalNet: 19.5,
    needsPayNowDetails: false,
    source: { key: 'card:fp_9a', kind: 'card', card: { brand: 'visa', last4: '4242' } },
  };
  const zincPayNowQuote: Record<string, unknown> = {
    ...zincCardQuote,
    quoteHash: 'qh-real-2',
    cardLegs: [],
    payNowLeg: {
      gross: 26.0,
      fee: 0.65,
      net: 25.35,
      absorbedByFee: false,
      parts: [{ lotId: '1f3e0000-0000-4000-8000-000000000003', amount: 26.0, reason: 'paynow_deposit' }],
    },
    totalGross: 26.0,
    totalFee: 0.65,
    totalNet: 25.35,
    needsPayNowDetails: true,
    source: { key: 'paynow', kind: 'paynow', card: null },
  };

  it('accepts the real card and PayNow quotes', () => {
    expect(parseSourceQuote(zincCardQuote, { source: 'card:fp_9a', amount: 20 })).not.toBeNull();
    expect(parseSourceQuote(zincPayNowQuote, { source: 'paynow', amount: 26 })).not.toBeNull();
  });

  it('accepts the real fresh quote inside a 409 quote_changed', () => {
    const problem = {
      status: 409,
      type: 'https://api.example.test/problems/quote_changed',
      data: { quote: zincCardQuote },
    };
    const out = classifyCreateCall(
      { kind: 'problem', problem },
      { source: 'card:fp_9a', amount: 20, quoteHash: 'old', clientRequestId: 'k' },
      20,
      v => parseSourceQuote(v, { source: 'card:fp_9a', amount: 20 }),
      'x',
    );
    expect(out).toEqual({ kind: 'quoteChanged', quote: zincCardQuote });
  });

  it('refuses another key, a kind that does not match, or a bare string', () => {
    expect(parseSourceQuote(zincCardQuote, { source: 'card:other', amount: 20 })).toBeNull();
    expect(
      parseSourceQuote(
        { ...zincCardQuote, source: { key: 'card:fp_9a', kind: 'paynow', card: null } },
        { source: 'card:fp_9a', amount: 20 },
      ),
    ).toBeNull();
    expect(
      parseSourceQuote({ ...zincCardQuote, source: 'card:fp_9a' }, { source: 'card:fp_9a', amount: 20 }),
    ).toBeNull();
  });
});

describe('buildSourceCreateReq', () => {
  const details = { payNowFullName: 'TAN AH KOW', payNowPhone: '+65-91234567' };
  it('card: exactly source, amount, quoteHash, clientRequestId (never PayNow details)', () => {
    const req = buildSourceCreateReq({ source: VISA, amount: 20 }, { quoteHash: 'h1' }, details, 'id-1');
    expect(req).toEqual({ source: VISA, amount: 20, quoteHash: 'h1', clientRequestId: 'id-1' });
  });
  it('PayNow: with the name and phone, and never without them', () => {
    expect(buildSourceCreateReq({ source: 'paynow', amount: 26 }, { quoteHash: 'h2' }, details, 'id-2')).toEqual({
      source: 'paynow',
      amount: 26,
      quoteHash: 'h2',
      clientRequestId: 'id-2',
      payNowFullName: 'TAN AH KOW',
      payNowPhone: '+65-91234567',
    });
    expect(buildSourceCreateReq({ source: 'paynow', amount: 26 }, { quoteHash: 'h2' }, null, 'id-2')).toBeNull();
  });
  it('amount_exceeds_available carries data.available', () => {
    expect(availableFromProblem({ available: 12.5 })).toBe(12.5);
    expect(availableFromProblem({ available: 'x' })).toBeNull();
    expect(availableFromProblem(null)).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// The v2 endpoints, end to end through the generated client and the dev mock
// ---------------------------------------------------------------------------

const make = (opts: Partial<MockOptions> & { scenario: PiecesScenario }) => {
  const calls: NonNullable<MockOptions['calls']> = [];
  const passthrough = vi.fn(async () => new Response('{}', { status: 418 }));
  const api = new Api({
    baseUrl: 'http://api.test',
    customFetch: createPiecesMockFetch({ calls, passthrough, ...opts }),
  });
  return { api, calls };
};

describe('v2 create, classified like the screen does it', () => {
  const failed = 'failed';
  const send = async (api: Api, req: Parameters<Api['vWithdrawalSourceCreate']>[1], totalGross: number) =>
    classifyCreateCall(
      await callPieces(() => api.vWithdrawalSourceCreate('1.0', req), failed),
      req,
      totalGross,
      v => parseSourceQuote(v, { source: req.source, amount: req.amount }),
      failed,
    );

  it('sources → quote → create (card) gives a single-source Pieces withdrawal; a replay returns it again', async () => {
    const { api, calls } = make({ scenario: 'restricted' });
    const listed = await callPieces(() => api.vWithdrawalSourcesDetail('1.0'), failed);
    expect(listed.kind).toBe('ok');
    const res = parseSources(listed.kind === 'ok' ? listed.data : null) as WithdrawalSourcesRes;
    expect(sourceRows(res).map(r => r.key)).toEqual(['card:amex-0005', VISA, 'paynow']);

    const q = await callPieces(() => api.vWithdrawalSourceQuoteCreate('1.0', { source: VISA, amount: 20 }), failed);
    const quote = parseSourceQuote(q.kind === 'ok' ? q.data : null, { source: VISA, amount: 20 }) as WithdrawalQuoteRes;
    expect(quote).not.toBeNull();
    const req = buildSourceCreateReq(
      { source: VISA, amount: 20 },
      quote,
      null,
      '66666666-6666-4666-8666-666666666666',
    )!;
    expect(await send(api, req, quote.totalGross)).toEqual({ kind: 'created' });
    // replay: same key, same body → 200 with the original
    expect(await send(api, req, quote.totalGross)).toEqual({ kind: 'created' });
    const body = calls.filter(c => c.method === 'POST' && c.path === '/Withdrawal')[0].body;
    expect(body).toEqual({
      source: VISA,
      amount: 20,
      quoteHash: quote.quoteHash,
      clientRequestId: req.clientRequestId,
    });

    const created = (await callPieces(() => api.vWithdrawalSourceCreate('1.0', req), failed)) as {
      data: WithdrawalRes;
    };
    const w = parsePiecesWithdrawal(created.data) as WithdrawalRes;
    expect(w).not.toBeNull();
    expect(isSingleSource(w)).toBe(true);
    expect(withdrawalSource(w)).toEqual({ kind: 'card', cardLabel: 'Visa •••• 4242' });
    expect(w.legs?.every(l => l.rail === 'Card')).toBe(true);
  });

  it('PayNow without name + phone is refused (nothing created); with them it creates one PayNow leg', async () => {
    const { api } = make({ scenario: 'payNowOnly' });
    const q = await callPieces(() => api.vWithdrawalSourceQuoteCreate('1.0', { source: 'paynow', amount: 30 }), failed);
    const quote = parseSourceQuote(q.kind === 'ok' ? q.data : null, {
      source: 'paynow',
      amount: 30,
    }) as WithdrawalQuoteRes;
    const bare = { source: 'paynow', amount: 30, quoteHash: quote.quoteHash, clientRequestId: 'k1' };
    const refused = await send(api, bare, quote.totalGross);
    expect(refused.kind).toBe('rejected');
    const ok = await send(
      api,
      { ...bare, clientRequestId: 'k2', payNowFullName: 'TAN AH KOW', payNowPhone: '+65-91234567' },
      quote.totalGross,
    );
    expect(ok).toEqual({ kind: 'created' });
  });

  it('409 quote_changed hands back a fresh quote for the same request', async () => {
    const { api } = make({ scenario: 'cardOnly', quoteChangedOnce: true });
    const q = await callPieces(() => api.vWithdrawalSourceQuoteCreate('1.0', { source: VISA, amount: 30 }), failed);
    const quote = parseSourceQuote(q.kind === 'ok' ? q.data : null, { source: VISA, amount: 30 }) as WithdrawalQuoteRes;
    const out = await send(
      api,
      buildSourceCreateReq({ source: VISA, amount: 30 }, quote, null, 'k3')!,
      quote.totalGross,
    );
    expect(out.kind).toBe('quoteChanged');
    expect((out as { quote: WithdrawalQuoteRes }).quote.quoteHash).not.toBe(quote.quoteHash);
  });

  it('quote errors: unknown source, more than available (with data.available), below the fee', async () => {
    const { api } = make({ scenario: 'cardOnly' });
    const code = async (source: string, amount: number) => {
      const r = await callPieces(() => api.vWithdrawalSourceQuoteCreate('1.0', { source, amount }), failed);
      return r.kind === 'problem' ? r.problem : null;
    };
    expect((await code('card:nope', 1))?.type).toMatch(/source_not_found$/);
    const over = await code(VISA, 31);
    expect(over?.type).toMatch(/amount_exceeds_available$/);
    expect(availableFromProblem(over?.data)).toBe(30);
    const { api: tiny } = make({ scenario: 'absorbedByFee' });
    const r = await callPieces(
      () => tiny.vWithdrawalSourceQuoteCreate('1.0', { source: 'paynow', amount: 0.02 }),
      failed,
    );
    expect(r.kind === 'problem' && r.problem.type).toMatch(/amount_below_fee$/);
  });

  it('a 5xx, a network error, a null body or another withdrawal are never "created"', () => {
    const req = { source: VISA, amount: 20, quoteHash: 'h', clientRequestId: 'k' };
    const check = (v: unknown) => parseSourceQuote(v, { source: VISA, amount: 20 });
    expect(
      classifyCreateCall({ kind: 'problem', problem: { status: 503, type: null } }, req, 20, check, 'x').kind,
    ).toBe('ambiguous');
    expect(classifyCreateCall({ kind: 'problem', problem: { status: 0 } }, req, 20, check, 'x').kind).toBe('ambiguous');
    expect(classifyCreateCall({ kind: 'ok', status: 201, data: null }, req, 20, check, 'x').kind).toBe('ambiguous');
    expect(classifyCreateCall({ kind: 'ok', status: 200, data: { principal: null } }, req, 20, check, 'x').kind).toBe(
      'ambiguous',
    );
    // wallet_busy: nothing changed, but it says nothing about an earlier attempt with this key → retry the same request
    const busy = { status: 409, type: 'https://x/problems/wallet_busy', data: {} };
    expect(classifyCreateCall({ kind: 'problem', problem: busy }, req, 20, check, 'x').kind).toBe('ambiguous');
    // a definitive refusal is a refusal
    const p = problemBody('source_not_found');
    expect(
      classifyCreateCall({ kind: 'problem', problem: { status: 400, type: p.type as string } }, req, 20, check, 'x')
        .kind,
    ).toBe('rejected');
  });
});

describe('quoteMatchesRequest / confirmAction: what Confirm says is what is sent', () => {
  it('matches only the same source and the same gross, to the cent', () => {
    const q = quoteFor(VISA, 20);
    expect(quoteMatchesRequest(q, { source: VISA, amount: 20 })).toBe(true);
    expect(quoteMatchesRequest(q, { source: VISA, amount: 1 })).toBe(false);
    expect(quoteMatchesRequest(q, { source: VISA, amount: 19.99 })).toBe(false);
    expect(quoteMatchesRequest(q, { source: PAYNOW_SOURCE, amount: 20 })).toBe(false);
    expect(quoteMatchesRequest(q, null)).toBe(false);
    expect(quoteMatchesRequest(null, { source: VISA, amount: 20 })).toBe(false);
  });
  it('states the quote’s rail, gross and net (and the card for a card source)', () => {
    const c = quoteFor(VISA, 20);
    expect(confirmAction(c)).toMatchObject({ rail: 'card', gross: 20, net: c.totalNet });
    const p = quoteFor(PAYNOW_SOURCE, 20);
    expect(confirmAction(p)).toEqual({ rail: 'paynow', gross: 20, net: p.totalNet });
  });
});
