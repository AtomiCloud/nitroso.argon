import { describe, expect, it } from 'vitest';
import {
  PIECES_PROBLEM_CODES,
  isDefinitiveRejection,
  parsePieces,
  parseQuote,
  problemCode,
  problemI18nKey,
  quoteFromProblem,
  shouldUseLegacyForm,
} from './problem';
import { computeQuote, problemBody } from '$lib/api/pieces-mock/server';
import { FEE_SPEC, SCENARIOS, LOT } from '$lib/api/pieces-mock/fixtures';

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

describe('problemCode', () => {
  it('reads the contract code from `code`', () => {
    for (const c of PIECES_PROBLEM_CODES) expect(problemCode({ code: c })).toBe(c);
  });
  it('falls back to the problem type URL', () => {
    expect(problemCode({ type: 'https://x.test/problems/quote_changed' })).toBe('quote_changed');
  });
  it('returns null for unknown or missing codes', () => {
    expect(problemCode({ code: 'something_else', type: 'about:blank' })).toBeNull();
    expect(problemCode(null)).toBeNull();
    expect(problemCode(undefined)).toBeNull();
  });
  it('maps known codes to an i18n key', () => {
    expect(problemI18nKey({ code: 'sync_unverified' })).toBe('withdrawals.pieces.problem.sync_unverified');
    expect(problemI18nKey({ code: 'nope' })).toBeNull();
  });
});

describe('shouldUseLegacyForm (pieces_not_enabled fallback)', () => {
  it('uses the old form for 400 pieces_not_enabled', () => {
    expect(shouldUseLegacyForm({ status: 400, code: 'pieces_not_enabled' })).toBe(true);
    expect(shouldUseLegacyForm(problemBody('pieces_not_enabled') as never)).toBe(true);
  });
  it('uses the old form for 404 (endpoint not deployed yet)', () => {
    expect(shouldUseLegacyForm({ status: 404, type: 'about:blank' })).toBe(true);
  });
  it('does NOT fall back on 5xx, network errors, 401 or other 400s', () => {
    expect(shouldUseLegacyForm({ status: 500 })).toBe(false);
    expect(shouldUseLegacyForm({ status: 503 })).toBe(false);
    expect(shouldUseLegacyForm({ status: 0, detail: 'network' })).toBe(false);
    expect(shouldUseLegacyForm({ status: 401 })).toBe(false);
    expect(shouldUseLegacyForm({ status: 400, code: 'amount_invalid' })).toBe(false);
    expect(shouldUseLegacyForm({})).toBe(false);
    expect(shouldUseLegacyForm(null)).toBe(false);
  });
});

describe('quote_changed', () => {
  it('reads the fresh quote only from the top-level `quote` field', () => {
    const q = quote();
    expect(quoteFromProblem({ status: 409, code: 'quote_changed', quote: q })?.quoteHash).toBe(q.quoteHash);
    expect(quoteFromProblem({ status: 409, code: 'quote_changed', data: { quote: q } })).toBeNull();
  });
  it('ignores a quote on any other problem and refuses partial quotes', () => {
    const q = quote();
    expect(quoteFromProblem({ status: 400, code: 'amount_invalid', quote: q })).toBeNull();
    expect(quoteFromProblem({ status: 409, code: 'quote_changed', quote: { quoteHash: 'x' } })).toBeNull();
  });
  it('parseQuote rejects truncated payloads', () => {
    const q = quote();
    expect(parseQuote(q)).not.toBeNull();
    expect(parseQuote({ ...q, quoteHash: '' })).toBeNull();
    expect(parseQuote({ ...q, totalNet: 'x' })).toBeNull();
    expect(parseQuote({ ...q, cardLegs: undefined })).toBeNull();
    expect(parseQuote(null)).toBeNull();
  });
});

describe('isDefinitiveRejection', () => {
  it('is true only for a recognised 4xx problem', () => {
    expect(isDefinitiveRejection({ status: 400, code: 'amount_invalid' })).toBe(true);
    expect(isDefinitiveRejection({ status: 409, code: 'sync_unverified' })).toBe(true);
    expect(isDefinitiveRejection({ status: 500, code: 'amount_invalid' })).toBe(false);
    expect(isDefinitiveRejection({ status: 400 })).toBe(false);
    expect(isDefinitiveRejection({ status: 0 })).toBe(false);
    expect(isDefinitiveRejection(null)).toBe(false);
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
