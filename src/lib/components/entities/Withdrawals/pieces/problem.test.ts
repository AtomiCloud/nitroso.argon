import { describe, expect, it } from 'vitest';
import {
  PIECES_PROBLEM_CODES,
  PIECES_PROBLEM_STATUS,
  isDefinitiveRejection,
  parsePieces,
  parseCreated,
  parseQuote,
  problemCode,
  problemI18nKey,
  quoteFromProblem,
  shouldUseLegacyForm,
  isLegacyWithdrawalFallback,
  typeSuffix,
} from './problem';
import { callPieces } from './call';
import { computeQuote, problemBody } from '$lib/api/pieces-mock/server';
import { FEE_SPEC, SCENARIOS, LOT } from '$lib/api/pieces-mock/fixtures';

const T = (c: string) => `https://api.example.test/problems/${c}`;

const quote = () => {
  const r = computeQuote({
    pieces: SCENARIOS.mixed.pieces,
    feeSpec: FEE_SPEC,
    picks: [{ lotId: LOT.card, amount: 20 }],
    verified: true,
  });
  if (!('quote' in r)) throw new Error('fixture quote failed');
  return r.quote;
};

describe("problemCode (v1.4: the type URL's last path segment)", () => {
  it('reads every contract code from the type suffix', () => {
    for (const c of PIECES_PROBLEM_CODES) expect(problemCode({ type: T(c) })).toBe(c);
  });
  it('ignores top-level special fields, query/fragment, trailing slashes and partial matches', () => {
    expect(problemCode({ type: T('quote_changed') + '/' })).toBe('quote_changed');
    expect(problemCode({ type: T('quote_changed') + '?x=1#y' })).toBe('quote_changed');
    expect(problemCode({ type: 'about:blank', ...({ code: 'quote_changed' } as object) })).toBeNull();
    expect(problemCode({ type: T('not_quote_changed_really') })).toBeNull();
    expect(problemCode({ type: T('quote_changed_v2') })).toBeNull();
  });
  it('returns null for unknown or missing codes', () => {
    expect(problemCode({ type: 'about:blank' })).toBeNull();
    expect(problemCode({})).toBeNull();
    expect(problemCode(null)).toBeNull();
    expect(typeSuffix(undefined)).toBe('');
  });
  it('maps known codes to an i18n key', () => {
    expect(problemI18nKey({ type: T('sync_unverified') })).toBe('withdrawals.pieces.problem.sync_unverified');
    expect(problemI18nKey({ type: T('nope') })).toBeNull();
    for (const c of PIECES_PROBLEM_CODES)
      expect(problemI18nKey({ type: T(c) })).toBe(`withdrawals.pieces.problem.${c}`);
  });
});

describe('shouldUseLegacyForm (pieces_not_enabled fallback, on the REAL http status)', () => {
  it('uses the old form for 400 pieces_not_enabled', () => {
    expect(shouldUseLegacyForm({ status: 400, type: T('pieces_not_enabled') })).toBe(true);
    expect(shouldUseLegacyForm(problemBody('pieces_not_enabled') as never)).toBe(true);
  });
  it('uses the old form for an actual 404 (endpoint not deployed yet), with or without a problem body', () => {
    expect(shouldUseLegacyForm({ status: 404, type: 'about:blank' })).toBe(true);
    expect(shouldUseLegacyForm({ status: 404 })).toBe(true);
  });
  it('does NOT fall back on 5xx, network errors, 401, 409 or other 400s', () => {
    expect(shouldUseLegacyForm({ status: 500 })).toBe(false);
    expect(shouldUseLegacyForm({ status: 503, type: T('pieces_not_enabled') })).toBe(false);
    expect(shouldUseLegacyForm({ status: 0, detail: 'network' })).toBe(false);
    expect(shouldUseLegacyForm({ status: 401 })).toBe(false);
    expect(shouldUseLegacyForm({ status: 409, type: T('pieces_unavailable') })).toBe(false);
    expect(shouldUseLegacyForm({ status: 400, type: T('amount_invalid') })).toBe(false);
    expect(shouldUseLegacyForm({})).toBe(false);
    expect(shouldUseLegacyForm(null)).toBe(false);
  });
});

describe('quote_changed', () => {
  it('reads the fresh quote from data.quote of an actual HTTP 409', () => {
    const q = quote();
    expect(quoteFromProblem({ status: 409, type: T('quote_changed'), data: { quote: q } })?.quoteHash).toBe(
      q.quoteHash,
    );
  });
  it('never from a top-level quote, another status, another code, or a partial quote', () => {
    const q = quote();
    expect(quoteFromProblem({ status: 409, type: T('quote_changed'), ...({ quote: q } as object) })).toBeNull();
    expect(quoteFromProblem({ status: 400, type: T('quote_changed'), data: { quote: q } })).toBeNull();
    expect(quoteFromProblem({ status: 0, type: T('quote_changed'), data: { quote: q } })).toBeNull();
    expect(quoteFromProblem({ status: 400, type: T('amount_invalid'), data: { quote: q } })).toBeNull();
    expect(quoteFromProblem({ status: 409, type: T('quote_changed'), data: { quote: { quoteHash: 'x' } } })).toBeNull();
  });
  it('parseQuote rejects truncated, malformed and self-contradicting quotes', () => {
    const q = quote();
    expect(parseQuote(q)).not.toBeNull();
    expect(parseQuote({ ...q, quoteHash: '' })).toBeNull();
    expect(parseQuote({ ...q, totalNet: 'x' })).toBeNull();
    expect(parseQuote({ ...q, cardLegs: undefined })).toBeNull();
    expect(parseQuote({ ...q, cardLegs: [{ ...q.cardLegs[0], card: null }] })).toBeNull();
    expect(parseQuote({ ...q, cardLegs: [{ ...q.cardLegs[0], verified: undefined }] })).toBeNull();
    expect(parseQuote(null)).toBeNull();
  });
  it('a null PayNow part cannot get through to rendering', () => {
    const r = computeQuote({
      pieces: SCENARIOS.mixed.pieces,
      feeSpec: FEE_SPEC,
      picks: [{ lotId: LOT.payNow, amount: 26 }],
      verified: true,
    });
    if (!('quote' in r)) throw new Error('x');
    const q = r.quote;
    expect(parseQuote(q)).not.toBeNull();
    expect(parseQuote({ ...q, payNowLeg: { ...q.payNowLeg, parts: [null] } })).toBeNull();
    expect(parseQuote({ ...q, payNowLeg: { ...q.payNowLeg, parts: [] } })).toBeNull();
  });
  it('needsPayNowDetails must agree with the PayNow leg (a non-absorbed leg can never skip the details)', () => {
    const r = computeQuote({
      pieces: SCENARIOS.mixed.pieces,
      feeSpec: FEE_SPEC,
      picks: [{ lotId: LOT.payNow, amount: 26 }],
      verified: true,
    });
    if (!('quote' in r)) throw new Error('x');
    expect(parseQuote({ ...r.quote, needsPayNowDetails: false })).toBeNull();
    const card = quote();
    expect(parseQuote({ ...card, needsPayNowDetails: true })).toBeNull();
    // a PayNow leg the fee fully absorbed needs no details; claiming it does is a contradiction
    const s2 = SCENARIOS.feeBiggerThanPayNow;
    const ab = computeQuote({
      pieces: s2.pieces,
      feeSpec: s2.feeSpec,
      picks: [
        { lotId: LOT.card, amount: 10 },
        { lotId: LOT.tiny, amount: 0.02 },
      ],
      verified: true,
    });
    if (!('quote' in ab)) throw new Error('x');
    expect(ab.quote.payNowLeg?.absorbedByFee).toBe(true);
    expect(parseQuote(ab.quote)).not.toBeNull();
    expect(parseQuote({ ...ab.quote, needsPayNowDetails: true })).toBeNull();
    // an "absorbed" leg that still has money left, or an allocation that does not add up, is refused
    expect(parseQuote({ ...ab.quote, payNowLeg: { ...ab.quote.payNowLeg!, net: 0.01, fee: 0.01 } })).toBeNull();
    expect(parseQuote({ ...r.quote, totalNet: r.quote.totalNet + 1 })).toBeNull();
    // the quote must be for exactly the picks it was asked for
    expect(parseQuote(r.quote, [{ lotId: LOT.payNow, amount: 26 }])).not.toBeNull();
    expect(parseQuote(r.quote, [{ lotId: LOT.payNow, amount: 25 }])).toBeNull();
    expect(parseQuote(r.quote, [{ lotId: LOT.card, amount: 26 }])).toBeNull();
    // unavailable card metadata is legitimate
    const q = quote();
    expect(parseQuote({ ...q, cardLegs: [{ ...q.cardLegs[0], card: { brand: null, last4: null } }] })).not.toBeNull();
  });
});

describe("isDefinitiveRejection (code AND the contract's http status)", () => {
  it('is true only for a recognised code with exactly its contract status', () => {
    for (const c of PIECES_PROBLEM_CODES)
      expect(isDefinitiveRejection({ status: PIECES_PROBLEM_STATUS[c], type: T(c) })).toBe(true);
    expect(isDefinitiveRejection({ status: 400, type: T('sync_unverified') })).toBe(false);
    expect(isDefinitiveRejection({ status: 503, type: T('amount_invalid') })).toBe(false);
    expect(isDefinitiveRejection({ status: 400 })).toBe(false);
    expect(isDefinitiveRejection({ status: 0 })).toBe(false);
    expect(isDefinitiveRejection(null)).toBe(false);
  });
});

describe('callPieces keeps the real http status', () => {
  const thrown = (status: number, error: unknown) => Object.assign(new Response(null, { status }), { error });
  it('a problem body claiming another status does not change the http status', async () => {
    const r = await callPieces(async () => {
      throw thrown(503, { type: T('amount_invalid'), title: 't', status: 400 });
    }, 'local');
    expect(r).toMatchObject({ kind: 'problem', problem: { status: 503, type: T('amount_invalid') } });
    if (r.kind === 'problem') expect(isDefinitiveRejection(r.problem)).toBe(false);
  });
  it('an empty or HTML 404 still reads as a 404 (legacy fallback)', async () => {
    for (const body of [undefined, new SyntaxError('Unexpected token <'), '<html>404</html>']) {
      const r = await callPieces(async () => {
        throw thrown(404, body);
      }, 'local');
      expect(r.kind === 'problem' && shouldUseLegacyForm(r.problem)).toBe(true);
    }
  });
  it('a network failure is status 0, never a refusal', async () => {
    const r = await callPieces(async () => {
      throw new TypeError('fetch failed');
    }, 'local detail');
    expect(r).toEqual({ kind: 'problem', problem: { type: null, detail: 'local detail', status: 0 } });
  });
  it('passes data through and returns a 2xx body as ok', async () => {
    expect(await callPieces(async () => ({ data: 42 }), 'x')).toEqual({ kind: 'ok', data: 42, status: 200 });
    const r = await callPieces(async () => {
      throw thrown(409, { type: T('quote_changed'), data: { quote: 1 } });
    }, 'x');
    expect(r.kind === 'problem' && r.problem.data).toEqual({ quote: 1 });
  });
});

describe('parseCreated (operation-specific)', () => {
  const ok = () => ({
    principal: {
      id: 'w1',
      flow: 'Pieces',
      quoteHash: 'h',
      record: { amount: 46, method: 'Pieces' },
      status: { status: 'Pending' },
      payNowFullName: 'TAN',
      payNowPhone: '+65-91234567',
    },
    legs: [{ id: 'l1', rail: 'Card', status: 'Pending', gross: 20, fee: 0, net: 20, absorbedByFee: false }],
  });
  it('accepts a real withdrawal that matches the request', () => {
    expect(
      parseCreated(ok(), {
        id: 'w1',
        quoteHash: 'h',
        totalGross: 46,
        status: 'Pending',
        payNow: { fullName: 'TAN', phone: '+65-91234567' },
      }),
    ).toEqual({ id: 'w1' });
  });
  it('refuses a mismatch on any of id / quote / total / status / submitted beneficiary', () => {
    expect(parseCreated(ok(), { id: 'other' })).toBeNull();
    expect(parseCreated(ok(), { quoteHash: 'x' })).toBeNull();
    expect(parseCreated(ok(), { totalGross: 45 })).toBeNull();
    expect(parseCreated(ok(), { status: 'Cancel' })).toBeNull();
    expect(parseCreated(ok(), { payNow: { fullName: 'TAN', phone: '+65-98765432' } })).toBeNull();
  });
  it('refuses malformed legs, unknown statuses and empty bodies', () => {
    expect(parseCreated({ ...ok(), legs: [null] })).toBeNull();
    expect(parseCreated({ ...ok(), legs: [{ id: 'l', rail: 'Wire', status: 'Pending', gross: 1 }] })).toBeNull();
    expect(parseCreated({ ...ok(), legs: [] })).toBeNull();
    // money on every leg must be sane: an empty id, a negative gross, gross-fee!=net, absorbed with money left
    const leg = (over: object) => ({ ...ok(), legs: [{ ...ok().legs[0], ...over }] });
    expect(parseCreated(leg({ id: '' }))).toBeNull();
    expect(parseCreated(leg({ gross: -1, net: -1 }))).toBeNull();
    expect(parseCreated(leg({ net: 19 }))).toBeNull();
    expect(parseCreated(leg({ absorbedByFee: true }))).toBeNull();
    expect(parseCreated(leg({ gross: 0, net: 0 }))).toBeNull();
    expect(parseCreated(leg({ gross: 20.005, net: 20.005 }))).toBeNull();
    expect(parseCreated(leg({ gross: 20, fee: 20, net: 0, absorbedByFee: true }))).toEqual({ id: 'w1' });
    const weird = ok();
    weird.principal.status.status = 'Weird';
    expect(parseCreated(weird)).toBeNull();
    expect(parseCreated(null)).toBeNull();
    expect(parseCreated({ principal: {}, legs: [] })).toBeNull();
  });
});

describe('parsePieces', () => {
  it('accepts every fixture scenario and refuses partial payloads', () => {
    for (const s of Object.values(SCENARIOS)) expect(parsePieces(s)).not.toBeNull();
    expect(parsePieces({ ...SCENARIOS.mixed, pieces: [{ id: 'x' }] })).toBeNull();
    expect(parsePieces({ ...SCENARIOS.mixed, verified: undefined })).toBeNull();
    expect(parsePieces(null)).toBeNull();
  });
});

describe('isLegacyWithdrawalFallback (zinc #133)', () => {
  it('is true only for a real 409 pieces_unavailable with data.legacyWithdrawal true', () => {
    expect(
      isLegacyWithdrawalFallback({ status: 409, type: T('pieces_unavailable'), data: { legacyWithdrawal: true } }),
    ).toBe(true);
  });
  it('is false without the flag, with a false flag, another status or another code', () => {
    expect(isLegacyWithdrawalFallback({ status: 409, type: T('pieces_unavailable'), data: {} })).toBe(false);
    expect(isLegacyWithdrawalFallback({ status: 409, type: T('pieces_unavailable') })).toBe(false);
    expect(
      isLegacyWithdrawalFallback({ status: 409, type: T('pieces_unavailable'), data: { legacyWithdrawal: false } }),
    ).toBe(false);
    expect(
      isLegacyWithdrawalFallback({ status: 400, type: T('pieces_unavailable'), data: { legacyWithdrawal: true } }),
    ).toBe(false);
    expect(isLegacyWithdrawalFallback({ status: 409, type: T('wallet_busy'), data: { legacyWithdrawal: true } })).toBe(
      false,
    );
    expect(isLegacyWithdrawalFallback(null)).toBe(false);
  });
});
