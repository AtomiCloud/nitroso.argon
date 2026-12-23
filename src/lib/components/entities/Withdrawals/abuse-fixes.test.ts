/**
 * The UI side of the zinc abuse fixes (#106 #107 #108 #109 #110): problem-code mapping, the minimum withdrawal,
 * the parked-card Reject gate and the Refresh gate.
 */
import { describe, it, expect, beforeAll } from 'vitest';
import { ZodError } from 'zod';
import { waitLocale } from 'svelte-i18n';
import en from '$lib/i18n/locales/en.json';
import zh from '$lib/i18n/locales/zh.json';
import ms from '$lib/i18n/locales/ms.json';
import {
  ABUSE_PROBLEM_CODES,
  ABUSE_PROBLEM_STATUS,
  PIECES_PROBLEM_CODES,
  describeProblem,
  isDefinitiveRejection,
  problemCode,
  problemI18nKey,
  retryAfterSeconds,
} from './pieces/problem';
import { callPieces } from './pieces/call';
import { retryAfterOf } from '$lib/utility';
import { MIN_WITHDRAWAL_AMOUNT, belowMinimum } from './minimum';
import { canRejectParkedCardRefund, classifyCreateWithdrawalFailure, makeCreateWithdrawalSchema } from './withdrawal';
import { canRefreshPayout } from './payout';
import { checkSourceAmount } from './pieces/sources';

beforeAll(async () => {
  await Promise.all([waitLocale('en'), waitLocale('zh'), waitLocale('ms')]);
});

const T = (c: string) => `https://api.zinc.test/docs/nitroso/zinc/api/v1/${c}`;
const get = (o: unknown, path: string): unknown =>
  path.split('.').reduce<unknown>((acc, k) => (acc as Record<string, unknown> | undefined)?.[k], o);

/** the t() the components use, backed by the real en catalog with {name} substitution */
const tEn = (key: string, values: Record<string, string | number> = {}): string => {
  const raw = get(en, key);
  if (typeof raw !== 'string') throw new Error(`missing en key ${key}`);
  return raw.replace(/\{(\w+)\}/g, (_, k) => String(values[k] ?? `{${k}}`));
};

describe('problem-code mapping (zinc abuse fixes)', () => {
  it('every new code is read from the type suffix and has the contract status', () => {
    for (const c of ABUSE_PROBLEM_CODES) {
      expect(problemCode({ type: T(c) })).toBe(c);
      expect(isDefinitiveRejection({ type: T(c), status: ABUSE_PROBLEM_STATUS[c] })).toBe(true);
      // a wrong status is not proof of a clean refusal
      expect(isDefinitiveRejection({ type: T(c), status: 500 })).toBe(false);
    }
  });

  it('covers every code zinc names in the task: minimum, invalid, 429s, freezes, funding, rail, claim, late, admin', () => {
    for (const c of [
      'amount_below_minimum',
      'rate_limited',
      'too_many_outstanding_payments',
      'funding_frozen',
      'withdrawals_frozen',
      'funding_unverified',
      'funding_reversed',
      'unknown_source',
      'card_rail_available',
      'manual_claim_required',
      'late_settlement_open',
      'late_unverified',
      'paynow_requires_admin',
      'payee_name_required',
    ])
      expect(problemCode({ type: T(c) }), c).toBe(c);
    for (const c of ['amount_invalid', 'sync_unverified', 'leg_rail_changed', 'payee_name_invalid'])
      expect(PIECES_PROBLEM_CODES as string[]).toContain(c);
  });

  it('the new codes are disjoint from the pieces contract codes', () => {
    for (const c of ABUSE_PROBLEM_CODES) expect(PIECES_PROBLEM_CODES as string[]).not.toContain(c);
  });

  it('rate_limited is a bare type (no URL) and still maps', () => {
    expect(problemCode({ type: 'rate_limited', status: 429 })).toBe('rate_limited');
    expect(isDefinitiveRejection({ type: 'rate_limited', status: 429 })).toBe(true);
  });

  it.each(['en', 'zh', 'ms'] as const)('every code has a message in %s (and the 429 wait variant)', locale => {
    const cat = { en, zh, ms }[locale];
    for (const c of [...ABUSE_PROBLEM_CODES, ...PIECES_PROBLEM_CODES]) {
      const key = problemI18nKey({ type: T(c) })!;
      expect(typeof get(cat, key), `${locale}: ${key}`).toBe('string');
    }
    expect(typeof get(cat, 'withdrawals.pieces.problem.rate_limited_wait')).toBe('string');
  });
});

describe('describeProblem', () => {
  it('amount_below_minimum says the minimum and offers the whole balance', () => {
    const text = describeProblem({ type: T('amount_below_minimum'), status: 400 }, tEn, 'fb');
    expect(text).toContain('below the minimum withdrawal');
    expect(text).toContain('whole remaining balance');
  });

  it('a 429 rate limit shows the Retry-After wait; without it a plain wait message', () => {
    const wait = describeProblem({ type: 'rate_limited', status: 429, retryAfter: 17 }, tEn, 'fb');
    expect(wait).toContain('17 seconds');
    const plain = describeProblem({ type: 'rate_limited', status: 429, retryAfter: null }, tEn, 'fb');
    expect(plain).not.toContain('{');
    expect(plain).toContain('Too many requests');
  });

  it('too_many_outstanding_payments, funding_frozen and withdrawals_frozen get clear words', () => {
    expect(describeProblem({ type: T('too_many_outstanding_payments'), status: 429 }, tEn, 'fb')).toContain(
      'unpaid top-ups',
    );
    expect(describeProblem({ type: T('funding_frozen'), status: 409 }, tEn, 'fb')).toContain('on hold');
    expect(describeProblem({ type: T('withdrawals_frozen'), status: 409 }, tEn, 'fb')).toContain('finance');
  });

  it('an unknown code falls back to the server detail, then to the caller fallback', () => {
    expect(describeProblem({ type: T('something_new'), detail: ' From zinc. ' }, tEn, 'fb')).toBe('From zinc.');
    expect(describeProblem({ type: T('something_new') }, tEn, 'fb')).toBe('fb');
    expect(describeProblem(null, tEn, 'fb')).toBe('fb');
  });

  it('retryAfterSeconds only trusts a sane positive number', () => {
    expect(retryAfterSeconds({ retryAfter: 12.2 })).toBe(13);
    for (const bad of [0, -1, NaN, 99999, null, undefined])
      expect(retryAfterSeconds({ retryAfter: bad as never })).toBeNull();
  });
});

describe('Retry-After', () => {
  it('reads the delta-seconds form only', () => {
    const r = (v: string | null) => ({ headers: new Headers(v == null ? {} : { 'retry-after': v }) });
    expect(retryAfterOf(r('30'))).toBe(30);
    expect(retryAfterOf(r(' 5 '))).toBe(5);
    for (const bad of [null, '0', 'Wed, 21 Oct 2026 07:28:00 GMT', '-3', '1.5', 'abc'])
      expect(retryAfterOf(r(bad))).toBeNull();
    expect(retryAfterOf({})).toBeNull();
  });

  it('callPieces carries the header of a 429 into the problem', async () => {
    const res = new Response(
      JSON.stringify({ type: 'rate_limited', title: 'Too Many Requests', status: 429, detail: 'slow down' }),
      {
        status: 429,
        headers: { 'retry-after': '42', 'content-type': 'application/json' },
      },
    );
    const body = await res.clone().json();
    const thrown = Object.assign(res, { error: body, data: null });
    const r = await callPieces(() => Promise.reject(thrown), 'local');
    expect(r.kind).toBe('problem');
    if (r.kind !== 'problem') return;
    expect(r.problem.status).toBe(429);
    expect(r.problem.retryAfter).toBe(42);
    expect(describeProblem(r.problem, tEn, 'fb')).toContain('42 seconds');
    expect(isDefinitiveRejection(r.problem)).toBe(true);
  });
});

describe('legacy create: a known refusal is a definitive "nothing was withdrawn"', () => {
  it('a 4xx with detail is rejected with the server reason', () => {
    expect(
      classifyCreateWithdrawalFailure({ type: T('amount_below_minimum'), status: 400, detail: 'Min S$1.00.' }),
    ).toEqual({
      kind: 'rejected',
      reason: 'Min S$1.00.',
    });
  });
  it('a 429 / frozen refusal without any detail is still definitive', () => {
    expect(classifyCreateWithdrawalFailure({ type: 'rate_limited', status: 429 })).toEqual({
      kind: 'rejected',
      reason: '',
    });
    expect(classifyCreateWithdrawalFailure({ type: T('withdrawals_frozen'), status: 409 })).toEqual({
      kind: 'rejected',
      reason: '',
    });
  });
  it('a 5xx or an unknown body stays unconfirmed (the withdrawal may exist)', () => {
    expect(classifyCreateWithdrawalFailure({ type: T('rate_limited'), status: 500 })).toEqual({ kind: 'unconfirmed' });
    expect(classifyCreateWithdrawalFailure({ status: 429 })).toEqual({ kind: 'unconfirmed' });
  });
});

describe('minimum withdrawal (zinc #107)', () => {
  it('is S$1.00', () => expect(MIN_WITHDRAWAL_AMOUNT).toBe(1));

  it('belowMinimum: only a partial amount under the minimum; the whole balance is always allowed', () => {
    expect(belowMinimum(0.99, 30)).toBe(true);
    expect(belowMinimum(0.12, 12)).toBe(true); // 12.00 can never become 100 x 0.12
    expect(belowMinimum(1, 30)).toBe(false);
    expect(belowMinimum(0.4, 0.4)).toBe(false); // the whole leftover goes out once
    expect(belowMinimum(0.4, null)).toBe(true); // unknown whole: nothing is exempted, the server decides
    expect(belowMinimum(0, 5)).toBe(false); // "must be more than zero" is another check
    expect(belowMinimum(NaN, 5)).toBe(false);
    expect(belowMinimum(0.1 + 0.2, 0.3)).toBe(false); // float noise: cents compare
  });

  it('legacy form schema: below S$1 is refused unless it is the whole usable balance', () => {
    const issues = (amount: number, usable: number, method: 'PayNow' | 'CardRefund' = 'CardRefund') => {
      try {
        makeCreateWithdrawalSchema('en', { usable, method, pool: 50 }).parse(
          method === 'PayNow' ? { amount, payNowNumber: '91234567', payeeName: 'Tan Ah Kow' } : { amount },
        );
        return [];
      } catch (e) {
        if (e instanceof ZodError) return e.issues.map(i => i.message);
        throw e;
      }
    };
    expect(issues(0.5, 20)).toEqual(['The minimum is S$1.00, or withdraw your whole remaining balance']);
    expect(issues(0.5, 20, 'PayNow')).toEqual(['The minimum is S$1.00, or withdraw your whole remaining balance']);
    expect(issues(0.4, 0.4)).toEqual([]);
    expect(issues(1, 20)).toEqual([]);
  });

  it('source form: below S$1 is refused unless it is the whole row; 0 and over-available keep their own errors', () => {
    const row = { availableCents: 3000 };
    expect(checkSourceAmount('0.50', row).error).toBe('belowMinimum');
    expect(checkSourceAmount('0.99', row).error).toBe('belowMinimum');
    expect(checkSourceAmount('1.00', row).error).toBeNull();
    expect(checkSourceAmount('0.40', { availableCents: 40 }).error).toBeNull();
    expect(checkSourceAmount('0.30', { availableCents: 40 }).error).toBe('belowMinimum');
    expect(checkSourceAmount('0', row).error).toBe('notPositive');
    expect(checkSourceAmount('31', row).error).toBe('exceedsAvailable');
  });
});

describe('Reject gate of a parked CARD withdrawal (zinc #110 GuardCardRelease)', () => {
  const parked = (
    refunds: { status: string; airwallexRefundId?: string | null }[] | null | undefined,
    status = 'RequireManualIntervention',
    method = 'CardRefund',
  ) =>
    canRejectParkedCardRefund({ status: { status } as never, record: { method } as never, refunds: refunds as never });

  it('offered when every fragment is Failed or Created without a refund id', () => {
    expect(parked([{ status: 'Failed', airwallexRefundId: 'r1' }])).toBe(true);
    expect(parked([{ status: 'Created', airwallexRefundId: null }])).toBe(true);
    expect(parked([{ status: 'Created' }, { status: 'Failed', airwallexRefundId: 'r1' }])).toBe(true);
    expect(parked([{ status: 'Created', airwallexRefundId: '  ' }])).toBe(true);
    expect(parked([])).toBe(true);
  });

  it('never when any fragment is Settled (the customer already got that money)', () => {
    expect(parked([{ status: 'Settled', airwallexRefundId: 'r1' }])).toBe(false);
    expect(
      parked([
        { status: 'Failed', airwallexRefundId: 'r1' },
        { status: 'Settled', airwallexRefundId: 'r2' },
      ]),
    ).toBe(false);
  });

  it('never when a fragment may still be live (Created WITH a refund id) or has an unknown status', () => {
    expect(parked([{ status: 'Created', airwallexRefundId: 'r1' }])).toBe(false);
    expect(
      parked([
        { status: 'Failed', airwallexRefundId: 'r1' },
        { status: 'Created', airwallexRefundId: 'r2' },
      ]),
    ).toBe(false);
    expect(parked([{ status: 'Processing', airwallexRefundId: null }])).toBe(false);
  });

  it('never when the refunds were not loaded, the status is not parked, or it is PayNow', () => {
    expect(parked(null)).toBe(false);
    expect(parked(undefined)).toBe(false);
    expect(parked([{ status: 'Failed' }], 'Processing')).toBe(false);
    expect(parked([{ status: 'Failed' }], 'Pending')).toBe(false);
    expect(parked([{ status: 'Failed' }], 'RequireManualIntervention', 'PayNow')).toBe(false);
  });
});

describe('Refresh status (reconcile) gate (zinc #110)', () => {
  const w = (status: string, method: string) => ({
    status: { status } as never,
    record: { method } as never,
    payout: null as never,
  });
  it('legacy card refunds can be refreshed while Processing', () => {
    expect(canRefreshPayout(w('Processing', 'CardRefund'))).toBe(true);
  });
  it('not once they are Pending, parked (zinc refuses reconcile of a parked card withdrawal) or ended', () => {
    for (const s of ['Pending', 'RequireManualIntervention', 'Completed', 'Rejected', 'Cancel'])
      expect(canRefreshPayout(w(s, 'CardRefund')), s).toBe(false);
  });
  it('PayNow keeps its own rule', () => {
    expect(canRefreshPayout(w('Processing', 'PayNow'))).toBe(true);
    expect(canRefreshPayout(w('Completed', 'PayNow'))).toBe(false);
  });
});

describe('card_money_unverified (zinc: the pieces could not be read to judge card money)', () => {
  it('is a known problem code with a plain-words message and a definitive 409 (nothing changed)', () => {
    expect(ABUSE_PROBLEM_CODES as string[]).toContain('card_money_unverified');
    expect(ABUSE_PROBLEM_STATUS.card_money_unverified).toBe(409);
    const problem = { type: T('card_money_unverified'), status: 409, detail: 'x' };
    expect(isDefinitiveRejection(problem)).toBe(true);
    expect(describeProblem(problem, tEn, 'fallback')).toBe(
      'Could not confirm where this money came from. Try again in a minute.',
    );
  });
});
