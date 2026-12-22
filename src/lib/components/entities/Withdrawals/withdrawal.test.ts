import { describe, it, expect, beforeAll } from 'vitest';
import { waitLocale } from 'svelte-i18n';
import { ZodError } from 'zod';
import {
  DEFAULT_WITHDRAWAL_SETTINGS,
  cardRefundTitleI18nKey,
  completeManualI18nPrefix,
  classifyCreateWithdrawalFailure,
  isCardRefund,
  isCreatedWithdrawal,
  isParkedCardRefund,
  makeCreateWithdrawalSchema,
  amountAboveCeiling,
  methodAvailability,
  normalizePayeeName,
  payNowCeiling,
  validateLegalName,
  methodSubmittable,
  reconcileMethod,
  rmiActions,
  REFUND_STATUS_BADGE,
  REFUND_SLOW_DAYS,
  refundProgress,
  shortenId,
  sliceError,
  sliceErrors,
  toCreateWithdrawalReq,
  withdrawalNet,
  type WithdrawalMethod,
} from './withdrawal';
import type { WithdrawalRefundRes } from '$lib/api/core/data-contracts';

// Importing the schema factory pulls in `$lib/i18n`, which registers the
// en/zh/ms catalogs and runs svelte-i18n `init` at module load. Warm all three
// dictionaries so the standalone formatter can resolve every
// `withdrawals.create.*` key (same setup as Wallets/transfer.test.ts).
beforeAll(async () => {
  await Promise.all([waitLocale('en'), waitLocale('zh'), waitLocale('ms')]);
});

type Opts = { usable: number; method: WithdrawalMethod; pool: number | null };

function issueFor(opts: Opts, value: unknown, locale: 'en' | 'zh' | 'ms' = 'en'): string[] {
  try {
    makeCreateWithdrawalSchema(locale, opts).parse(value);
  } catch (e) {
    if (e instanceof ZodError) return e.issues.map(i => i.message);
    throw e;
  }
  return [];
}

describe('makeCreateWithdrawalSchema — CardRefund', () => {
  const opts: Opts = { usable: 100, method: 'CardRefund', pool: 40 };

  it('accepts an amount within both the wallet and the pool, without a PayNow number', () => {
    const v = makeCreateWithdrawalSchema('en', opts).parse({ amount: 40 });
    expect(v).toEqual({ amount: 40 });
  });

  it('rejects amounts above the refundable pool', () => {
    expect(issueFor(opts, { amount: 40.01 })).toEqual(['Amount must be within what is refundable to your cards']);
  });

  it('rejects amounts above the wallet even when the pool is larger', () => {
    const rich: Opts = { usable: 30, method: 'CardRefund', pool: 500 };
    expect(issueFor(rich, { amount: 31 })).toEqual(['Amount must be less than or equal to your usable balance']);
  });

  it('rejects zero and non-finite amounts', () => {
    expect(issueFor(opts, { amount: 0 })).toContain('Amount must be greater than 0');
    expect(issueFor(opts, { amount: Infinity }).length).toBeGreaterThan(0);
  });

  it('omits the pool bound while the pool is unknown (null) — the component blocks submit separately', () => {
    const loading: Opts = { usable: 100, method: 'CardRefund', pool: null };
    expect(issueFor(loading, { amount: 99 })).toEqual([]);
  });

  it('ignores any stray payNowNumber input (field is hidden in card mode)', () => {
    const v = makeCreateWithdrawalSchema('en', opts).parse({ amount: 10, payNowNumber: '12345678' });
    expect(v).toEqual({ amount: 10 });
  });

  it('localizes the pool-bound message (zh/ms differ from en)', () => {
    const messages = (['en', 'zh', 'ms'] as const).map(l => issueFor(opts, { amount: 41 }, l)[0]);
    expect(new Set(messages).size).toBe(3);
    expect(messages[1]).not.toContain('Amount must be');
  });
});

describe('makeCreateWithdrawalSchema — PayNow', () => {
  const opts: Opts = { usable: 100, method: 'PayNow', pool: null };
  const payeeName = 'Tan Ah Kow';

  it('requires an 8-digit PayNow number', () => {
    expect(issueFor(opts, { amount: 10, payNowNumber: '1234567', payeeName })).toEqual([
      'PayNow number must be exactly 8 digits',
    ]);
    expect(issueFor(opts, { amount: 10, payNowNumber: '', payeeName })).toEqual([
      'PayNow number must be exactly 8 digits',
    ]);
    expect(issueFor(opts, { amount: 10, payNowNumber: '91234567', payeeName })).toEqual([]);
  });

  it('never applies a pool bound, even if a pool is passed', () => {
    const withPool: Opts = { usable: 100, method: 'PayNow', pool: 5 };
    expect(issueFor(withPool, { amount: 50, payNowNumber: '91234567', payeeName })).toEqual([]);
  });

  it('requires the full legal name, with a message per rule', () => {
    const base = { amount: 10, payNowNumber: '91234567' };
    expect(issueFor(opts, base)).toEqual(['Enter your full legal name.']);
    expect(issueFor(opts, { ...base, payeeName: '   ' })).toEqual(['Enter your full legal name.']);
    expect(issueFor(opts, { ...base, payeeName: ' A ' })).toEqual(['Your name must be at least 2 characters.']);
    expect(issueFor(opts, { ...base, payeeName: 'a'.repeat(141) })).toEqual([
      'Your name cannot be longer than 140 characters.',
    ]);
    expect(issueFor(opts, { ...base, payeeName: 'Tan & Co' })).toEqual(["Use only letters, spaces and . , ' -"]);
  });

  it('outputs the name trimmed with whitespace collapsed', () => {
    const v = makeCreateWithdrawalSchema('en', opts).parse({
      amount: 10,
      payNowNumber: '91234567',
      payeeName: '  Tan \t Ah   Kow ',
    });
    expect(v.payeeName).toBe('Tan Ah Kow');
  });

  it('localizes the name messages', () => {
    const base = { amount: 10, payNowNumber: '91234567', payeeName: '' };
    expect(issueFor(opts, base, 'zh')).toEqual(['请输入您的法定全名。']);
    expect(issueFor(opts, base, 'ms')).toEqual(['Masukkan nama penuh sah anda.']);
  });
});

describe('validateLegalName', () => {
  it('requires a name', () => {
    expect(validateLegalName('')).toBe('required');
    expect(validateLegalName(' \t ')).toBe('required');
    expect(validateLegalName(null)).toBe('required');
    expect(validateLegalName(undefined)).toBe('required');
  });

  it('bounds the normalized length at 2–140', () => {
    expect(validateLegalName('A')).toBe('tooShort');
    expect(validateLegalName('  A  ')).toBe('tooShort');
    expect(validateLegalName('Al')).toBeNull();
    expect(validateLegalName('a'.repeat(140))).toBeNull();
    expect(validateLegalName('a'.repeat(141))).toBe('tooLong');
    // whitespace is collapsed before measuring
    expect(validateLegalName('a' + ' '.repeat(200) + 'b')).toBeNull();
  });

  it("accepts letters of any script, combining marks, spaces and . , ' -", () => {
    expect(validateLegalName("Tan Ah Kow, Jr. O'Brien-Lee")).toBeNull();
    expect(validateLegalName('陈大文')).toBeNull();
    expect(validateLegalName('José Muñoz')).toBeNull();
    expect(validateLegalName('Jose\u0301 Mun\u0303oz')).toBeNull(); // decomposed accents
    expect(validateLegalName('สมชาย ใจดี')).toBeNull(); // Thai vowel signs are combining marks
    expect(validateLegalName('राजेश कुमार')).toBeNull(); // Devanagari matras
    expect(validateLegalName('Nur Aisyah binti Ahmad')).toBeNull();
    expect(validateLegalName('Tan\tAh')).toBeNull(); // tab collapses to a space
  });

  it('rejects anything else, and names with no letter', () => {
    for (const bad of [
      'Tan s/o Lim',
      'Tan @ Home',
      'Tan & Co',
      'Tan (Pte)',
      'Bob 99',
      'O’Brien',
      'Bob <b>',
      '--',
      '. ,',
      "'-'",
    ]) {
      expect(validateLegalName(bad), bad).toBe('invalidChars');
    }
    expect(validateLegalName('\u0301\u0301')).toBe('invalidChars'); // marks alone are not letters
  });

  it('normalizes by trimming and collapsing whitespace', () => {
    expect(normalizePayeeName('  Tan \t Ah\n  Kow ')).toBe('Tan Ah Kow');
    expect(normalizePayeeName(undefined)).toBe('');
  });
});

describe('methodAvailability', () => {
  const on = { cardRefundEnabled: true };
  const off = { cardRefundEnabled: false };

  describe('card option', () => {
    it('is selectable when the policy allows card refunds', () => {
      expect(methodAvailability({ ...on, payNowMode: 'Enabled' }, 100, 10).card).toBe('selectable');
    });

    it('is disabled (visible, with a note) when the policy turns card refunds off', () => {
      expect(methodAvailability({ ...off, payNowMode: 'Enabled' }, 100, 10).card).toBe('disabled');
    });
  });

  describe('payNow — mode Enabled', () => {
    it('is always selectable, regardless of pool and amount', () => {
      expect(methodAvailability({ ...on, payNowMode: 'Enabled' }, 100, 10).payNow).toBe('selectable');
      expect(methodAvailability({ ...on, payNowMode: 'Enabled' }, null, 0).payNow).toBe('selectable');
    });
  });

  describe('payNow — mode Disabled', () => {
    it('is hidden entirely', () => {
      expect(methodAvailability({ ...on, payNowMode: 'Disabled' }, 100, 500).payNow).toBe('hidden');
    });
  });

  describe('payNow — mode FallbackOnly', () => {
    const s = { ...on, payNowMode: 'FallbackOnly' };

    it('stays locked while the amount is within the pool', () => {
      expect(methodAvailability(s, 100, 50).payNow).toBe('locked');
    });

    it('stays locked at exactly the pool boundary (zinc unlocks strictly on pool < amount)', () => {
      expect(methodAvailability(s, 100, 100).payNow).toBe('locked');
    });

    it('unlocks reactively once the amount exceeds the pool', () => {
      expect(methodAvailability(s, 100, 100.01).payNow).toBe('selectable');
    });

    it('unlocks for any positive amount when the pool is zero', () => {
      expect(methodAvailability(s, 0, 0.01).payNow).toBe('selectable');
    });

    it('stays locked while the pool is unknown (loading/failed) or the amount is not a number', () => {
      expect(methodAvailability(s, null, 500).payNow).toBe('locked');
      expect(methodAvailability(s, 100, NaN).payNow).toBe('locked');
    });

    it('treats an unknown mode as FallbackOnly (conservative default)', () => {
      expect(methodAvailability({ ...on, payNowMode: 'SomethingNew' }, 100, 50).payNow).toBe('locked');
      expect(methodAvailability({ ...on, payNowMode: 'SomethingNew' }, 100, 200).payNow).toBe('selectable');
    });
  });

  // zinc #145: the server sends the exact room a classic PayNow may take (payNowRoom) and the money a card refused
  describe('payNow — FallbackOnly with the room rule (zinc #145)', () => {
    const s = { ...on, payNowMode: 'FallbackOnly' };

    it('old zinc (no room field): keeps the old rule exactly — unlocked only above the pool', () => {
      for (const room of [
        undefined,
        null,
        {},
        { payNowRoom: null },
        { payNowRoom: undefined, refundRejectedByCard: 50 },
      ]) {
        expect(methodAvailability(s, 100, 5, room).payNow).toBe('locked');
        expect(methodAvailability(s, 100, 100, room).payNow).toBe('locked');
        expect(methodAvailability(s, 100, 101, room).payNow).toBe('selectable');
        expect(methodAvailability(s, 0, 1, room).payNow).toBe('selectable');
      }
    });

    it('room 0: PayNow never opens, whatever the amount or pool (even an empty pool)', () => {
      for (const pool of [0, 100, null]) {
        expect(methodAvailability(s, pool, 5, { payNowRoom: 0 }).payNow).toBe('locked');
        expect(methodAvailability(s, pool, 500, { payNowRoom: 0 }).payNow).toBe('locked');
        expect(methodAvailability(s, pool, 0, { payNowRoom: 0 }).payNow).toBe('locked');
      }
    });

    it('card 100 + PayNow 5 (room 5 < pool 100): opens for 5, stays locked for 101 (the H2 hole)', () => {
      const room = { payNowRoom: 5 };
      expect(methodAvailability(s, 100, 5, room).payNow).toBe('selectable');
      expect(methodAvailability(s, 100, 0.01, room).payNow).toBe('selectable');
      expect(methodAvailability(s, 100, 5.01, room).payNow).toBe('locked');
      expect(methodAvailability(s, 100, 101, room).payNow).toBe('locked');
    });

    it('room >= amount: opens, including at the exact boundary and when the room is above the pool', () => {
      expect(methodAvailability(s, 20, 50, { payNowRoom: 80 }).payNow).toBe('selectable');
      expect(methodAvailability(s, 20, 80, { payNowRoom: 80 }).payNow).toBe('selectable');
      expect(methodAvailability(s, 20, 80.01, { payNowRoom: 80 }).payNow).toBe('locked');
    });

    it('money a card refused: the ceiling is the larger of room and refused', () => {
      const room = { payNowRoom: 5, refundRejectedByCard: 30 };
      expect(methodAvailability(s, 100, 30, room).payNow).toBe('selectable');
      expect(methodAvailability(s, 100, 30.01, room).payNow).toBe('locked');
      // a smaller refused amount does not shrink the room
      expect(methodAvailability(s, 100, 5, { payNowRoom: 5, refundRejectedByCard: 2 }).payNow).toBe('selectable');
      // room 0 but a refused card refund: PayNow opens up to the refused amount
      expect(methodAvailability(s, 100, 30, { payNowRoom: 0, refundRejectedByCard: 30 }).payNow).toBe('selectable');
    });

    it('no amount typed yet: stays locked while card money exists, opens by default when none is refundable', () => {
      expect(methodAvailability(s, 100, 0, { payNowRoom: 5 }).payNow).toBe('locked');
      expect(methodAvailability(s, 100, NaN, { payNowRoom: 5 }).payNow).toBe('locked');
      expect(methodAvailability(s, 0, 0, { payNowRoom: 40 }).payNow).toBe('selectable');
      // ... but an amount above the room still locks it, even with an empty pool
      expect(methodAvailability(s, 0, 41, { payNowRoom: 40 }).payNow).toBe('locked');
    });

    it('the card option is unchanged by the room (selectable, greyed only when the pool is empty and PayNow is open)', () => {
      expect(methodAvailability(s, 100, 5, { payNowRoom: 5 }).card).toBe('selectable');
      expect(methodAvailability(s, 100, 50, { payNowRoom: 5 }).card).toBe('selectable');
      expect(methodAvailability(s, 0, 0, { payNowRoom: 40 }).card).toBe('empty');
      expect(methodAvailability(s, 0, 0, { payNowRoom: 0 }).card).toBe('selectable');
    });

    it('treats an unknown mode like FallbackOnly', () => {
      const u = { ...on, payNowMode: 'SomethingNew' };
      expect(methodAvailability(u, 100, 5, { payNowRoom: 5 }).payNow).toBe('selectable');
      expect(methodAvailability(u, 100, 101, { payNowRoom: 5 }).payNow).toBe('locked');
    });

    it('mode Enabled stays always selectable and Disabled hidden, whatever the room says', () => {
      expect(methodAvailability({ ...on, payNowMode: 'Enabled' }, 100, 500, { payNowRoom: 0 }).payNow).toBe(
        'selectable',
      );
      expect(methodAvailability({ ...on, payNowMode: 'Enabled' }, 100, 5, { payNowRoom: 80 }).payNow).toBe(
        'selectable',
      );
      expect(methodAvailability({ ...on, payNowMode: 'Disabled' }, 100, 5, { payNowRoom: 80 }).payNow).toBe('hidden');
    });
  });

  describe('payNowCeiling / amountAboveCeiling', () => {
    const fb = { payNowMode: 'FallbackOnly' };

    it('is null when the room rule does not apply (old zinc, Enabled, Disabled)', () => {
      expect(payNowCeiling(fb, null)).toBeNull();
      expect(payNowCeiling(fb, {})).toBeNull();
      expect(payNowCeiling(fb, { refundRejectedByCard: 9 })).toBeNull();
      expect(payNowCeiling({ payNowMode: 'Enabled' }, { payNowRoom: 5 })).toBeNull();
      expect(payNowCeiling({ payNowMode: 'Disabled' }, { payNowRoom: 5 })).toBeNull();
    });

    it('is max(room, refused), floored to the cent, never negative', () => {
      expect(payNowCeiling(fb, { payNowRoom: 5 })).toBe(5);
      expect(payNowCeiling(fb, { payNowRoom: 5, refundRejectedByCard: 30.5 })).toBe(30.5);
      expect(payNowCeiling(fb, { payNowRoom: 5.019 })).toBe(5.01);
      expect(payNowCeiling(fb, { payNowRoom: -3 })).toBe(0);
      expect(payNowCeiling(fb, { payNowRoom: 0 })).toBe(0);
    });

    it('amountAboveCeiling is false without a ceiling or a valid amount, true only strictly above', () => {
      expect(amountAboveCeiling(null, 500)).toBe(false);
      expect(amountAboveCeiling(5, 0)).toBe(false);
      expect(amountAboveCeiling(5, NaN)).toBe(false);
      expect(amountAboveCeiling(5, 5)).toBe(false);
      expect(amountAboveCeiling(5, 5.01)).toBe(true);
      expect(amountAboveCeiling(0, 0.01)).toBe(true);
    });
  });

  describe('unavailable — no rail open at all', () => {
    it('flags card-off + payNow-hidden as fully unavailable', () => {
      const a = methodAvailability({ ...off, payNowMode: 'Disabled' }, 100, 10);
      expect(a).toEqual({ card: 'disabled', payNow: 'hidden', unavailable: true });
    });

    it('is not flagged while any rail can (eventually) be used', () => {
      // card off but PayNow reachable via fallback
      expect(methodAvailability({ ...off, payNowMode: 'FallbackOnly' }, 100, 10).unavailable).toBe(false);
      // paynow hidden but card on
      expect(methodAvailability({ ...on, payNowMode: 'Disabled' }, 100, 10).unavailable).toBe(false);
    });
  });

  it('zinc defaults (card on, FallbackOnly, sweep off) produce the pre-settings UI: card selectable, PayNow locked', () => {
    const a = methodAvailability(DEFAULT_WITHDRAWAL_SETTINGS, null, 0);
    expect(a).toEqual({ card: 'selectable', payNow: 'locked', unavailable: false });
    expect(DEFAULT_WITHDRAWAL_SETTINGS.sweepEnabled).toBe(false);
  });
});

/**
 * Walks the create-withdrawal dialog's derived state the same way
 * CreateWithdrawal.svelte does: availability from policy + pool + amount,
 * reconcile the selected method, then gate the Request button on the method
 * being submittable AND the form passing the method's schema.
 */
function dialog(
  settings: { cardRefundEnabled: boolean; payNowMode: string },
  pool: number | null,
  form: { amount: number; payNowNumber?: string; payeeName?: string },
  selected: WithdrawalMethod = 'CardRefund',
) {
  const availability = methodAvailability(settings, pool, form.amount);
  const { method, announceBackToCard } = reconcileMethod(selected, availability);
  // a valid legal name unless the case says otherwise (the name has its own tests)
  const formValid = makeCreateWithdrawalSchema('en', { usable: 100, method, pool }).safeParse({
    payeeName: 'Tan Ah Kow',
    ...form,
  }).success;
  return {
    availability,
    method,
    announceBackToCard,
    requestEnabled: methodSubmittable(method, availability, pool) && formValid,
  };
}

describe('withdraw dialog — no refundable card money (empty pool)', () => {
  const fallback = { cardRefundEnabled: true, payNowMode: 'FallbackOnly' };

  it('pool 0 at amount 0: card is not selectable, PayNow is open and selected by default', () => {
    const d = dialog(fallback, 0, { amount: 0, payNowNumber: '' });
    expect(d.availability).toEqual({ card: 'empty', payNow: 'selectable', unavailable: false });
    expect(d.method).toBe('PayNow');
    expect(d.announceBackToCard).toBe(false);
    // nothing typed yet, so Request waits for a valid amount
    expect(d.requestEnabled).toBe(false);
  });

  it('pool 0: Request is enabled once the amount (and PayNow number) are valid', () => {
    expect(dialog(fallback, 0, { amount: 25, payNowNumber: '' }).requestEnabled).toBe(false);
    const d = dialog(fallback, 0, { amount: 25, payNowNumber: '91234567' });
    expect(d.method).toBe('PayNow');
    expect(d.requestEnabled).toBe(true);
  });

  it('pool 0 stays on PayNow for every amount, including a non-number while typing', () => {
    for (const amount of [0, 0.01, 50, NaN]) {
      const d = dialog(fallback, 0, { amount }, 'PayNow');
      expect(d.availability.card).toBe('empty');
      expect(d.availability.payNow).toBe('selectable');
      expect(d.method).toBe('PayNow');
    }
  });

  it('a user with no card payments at all (zinc sums no payments to a pool of 0) gets the same dialog', () => {
    // zinc's RefundablePool is the Sum() over the user's card payments in the
    // window, so "no card payments" reaches the client as a loaded pool of 0
    const noPayments = 0;
    const d = dialog(fallback, noPayments, { amount: 10, payNowNumber: '91234567' });
    expect(d.availability.card).toBe('empty');
    expect(d.method).toBe('PayNow');
    expect(d.requestEnabled).toBe(true);
  });

  it('pool 0 with PayNow Enabled also greys out card and selects PayNow', () => {
    const d = dialog({ cardRefundEnabled: true, payNowMode: 'Enabled' }, 0, { amount: 0 });
    expect(d.availability.card).toBe('empty');
    expect(d.method).toBe('PayNow');
  });

  it('pool 0 with PayNow Disabled keeps card as the (explained, blocked) option — never a dead "unavailable"', () => {
    const d = dialog({ cardRefundEnabled: true, payNowMode: 'Disabled' }, 0, { amount: 10 });
    expect(d.availability).toEqual({ card: 'selectable', payNow: 'hidden', unavailable: false });
    expect(d.method).toBe('CardRefund');
    expect(d.requestEnabled).toBe(false);
  });

  it('policy-disabled card still reads as disabled (not empty) when the pool is 0', () => {
    const a = methodAvailability({ cardRefundEnabled: false, payNowMode: 'FallbackOnly' }, 0, 0);
    expect(a.card).toBe('disabled');
    expect(a.payNow).toBe('selectable');
  });
});

describe('withdraw dialog — pool still loading or failed to load (null)', () => {
  const fallback = { cardRefundEnabled: true, payNowMode: 'FallbackOnly' };

  it('keeps today’s behaviour: card selected and selectable, PayNow locked, no flash-select', () => {
    for (const amount of [0, 10, 500]) {
      const d = dialog(fallback, null, { amount, payNowNumber: '91234567' });
      expect(d.availability).toEqual({ card: 'selectable', payNow: 'locked', unavailable: false });
      expect(d.method).toBe('CardRefund');
      // card can't be submitted until the pool is known
      expect(d.requestEnabled).toBe(false);
    }
  });
});

describe('withdraw dialog — refundable card money available (pool > 0) is unchanged', () => {
  const fallback = { cardRefundEnabled: true, payNowMode: 'FallbackOnly' };

  it('card is the default; PayNow stays locked while the amount fits the pool', () => {
    const d = dialog(fallback, 40, { amount: 0 });
    expect(d.availability).toEqual({ card: 'selectable', payNow: 'locked', unavailable: false });
    expect(d.method).toBe('CardRefund');
  });

  it('card within the pool can be requested', () => {
    expect(dialog(fallback, 40, { amount: 40 }).requestEnabled).toBe(true);
  });

  it('PayNow unlocks only once the amount exceeds the pool, without moving the user off card', () => {
    const d = dialog(fallback, 40, { amount: 40.01 });
    expect(d.availability.payNow).toBe('selectable');
    expect(d.availability.card).toBe('selectable');
    // the user's card choice is not silently switched to PayNow
    expect(d.method).toBe('CardRefund');
    // card can't cover it, so Request stays off until they pick PayNow
    expect(d.requestEnabled).toBe(false);
    const p = dialog(fallback, 40, { amount: 40.01, payNowNumber: '91234567' }, 'PayNow');
    expect(p.method).toBe('PayNow');
    expect(p.requestEnabled).toBe(true);
  });

  it('a user who picked PayNow keeps it while the amount stays above the pool', () => {
    expect(dialog(fallback, 40, { amount: 80 }, 'PayNow').method).toBe('PayNow');
  });

  it('lowering the amount back within the pool flips PayNow to card with the announced note (existing behaviour)', () => {
    const d = dialog(fallback, 40, { amount: 20 }, 'PayNow');
    expect(d.method).toBe('CardRefund');
    expect(d.announceBackToCard).toBe(true);
  });

  it('a PayNow-mode change on load flips back to card silently (existing behaviour)', () => {
    const d = dialog({ cardRefundEnabled: true, payNowMode: 'Disabled' }, 40, { amount: 80 }, 'PayNow');
    expect(d.method).toBe('CardRefund');
    expect(d.announceBackToCard).toBe(false);
  });

  it('policy-disabled card moves the selection to an open PayNow (existing behaviour)', () => {
    const d = dialog({ cardRefundEnabled: false, payNowMode: 'Enabled' }, 40, { amount: 10 });
    expect(d.method).toBe('PayNow');
  });
});

describe('toCreateWithdrawalReq', () => {
  it('CardRefund sends method without any payNowNumber or payeeName', () => {
    const req = toCreateWithdrawalReq('CardRefund', { amount: 25, payNowNumber: '91234567', payeeName: 'Tan Ah Kow' });
    expect(req).toEqual({ amount: 25, method: 'CardRefund' });
    expect('payNowNumber' in req).toBe(false);
    expect('payeeName' in req).toBe(false);
  });

  it('PayNow sends the number, the normalized legal name and the explicit method', () => {
    expect(
      toCreateWithdrawalReq('PayNow', { amount: 25, payNowNumber: '91234567', payeeName: '  Tan   Ah Kow ' }),
    ).toEqual({
      amount: 25,
      payNowNumber: '91234567',
      payeeName: 'Tan Ah Kow',
      method: 'PayNow',
    });
  });
});

describe('isCardRefund', () => {
  it('reads CardRefund records', () => {
    expect(isCardRefund({ method: 'CardRefund' })).toBe(true);
  });

  it('reads PayNow and legacy (missing-method) records as PayNow', () => {
    expect(isCardRefund({ method: 'PayNow' })).toBe(false);
    expect(isCardRefund({ method: undefined as unknown as string })).toBe(false);
  });
});

describe('shortenId', () => {
  it('shortens long gateway ids, keeping head and tail', () => {
    expect(shortenId('int_hkdmr4nx9ghxxvpndns')).toBe('int_hkdmr4…ndns');
  });

  it('leaves short ids untouched', () => {
    expect(shortenId('int_short')).toBe('int_short');
    // exactly at the head+tail+1 boundary stays whole
    expect(shortenId('123456789012345')).toBe('123456789012345');
  });
});

describe('REFUND_STATUS_BADGE', () => {
  it('covers exactly the three zinc refund statuses with the spec colors', () => {
    expect(REFUND_STATUS_BADGE).toEqual({
      Created: 'bg-amber-500',
      Settled: 'bg-green-500',
      Failed: 'bg-red-500',
    });
  });
});

describe('cardRefundTitleI18nKey', () => {
  // The honest card-refund title must differentiate "the money has actually
  // landed on the card" (Completed → "refunded") from "we initiated a refund
  // against the card and are waiting on Airwallex" (everything else →
  // "initiated" / "pending").
  const INITIATED_STATES = ['Pending', 'Processing', 'Cancel', 'Rejected', 'RequireManualIntervention'] as const;

  it('only Completed reads as fully "refunded"', () => {
    expect(cardRefundTitleI18nKey('Completed')).toBe('withdrawals.card.amountToCardCompleted');
  });

  it('maps every non-Completed zinc status to a non-refunded phrasing', () => {
    for (const status of INITIATED_STATES) {
      const key = cardRefundTitleI18nKey(status);
      expect(key).not.toBe('withdrawals.card.amountToCardCompleted');
      expect(key.startsWith('withdrawals.card.amountToCard')).toBe(true);
    }
  });

  it('falls back to the Pending key for unknown / null / undefined statuses so the UI never breaks', () => {
    // The withdrawal row's status is typed `string | null | undefined` on
    // the wire; unknown strings, null, and undefined must all land on the
    // most conservative (Pending) wording — no claim about whether the
    // refund is in flight.
    expect(cardRefundTitleI18nKey('SomethingNew')).toBe('withdrawals.card.amountToCardPending');
    expect(cardRefundTitleI18nKey(null)).toBe('withdrawals.card.amountToCardPending');
    expect(cardRefundTitleI18nKey(undefined)).toBe('withdrawals.card.amountToCardPending');
  });
});

describe('sliceError', () => {
  it('returns the trimmed message when one is recorded', () => {
    expect(sliceError({ lastError: '  card_expired: The card has expired  ' })).toBe(
      'card_expired: The card has expired',
    );
  });

  it('returns null for null / undefined / blank messages', () => {
    expect(sliceError({ lastError: null })).toBeNull();
    expect(sliceError({ lastError: undefined })).toBeNull();
    expect(sliceError({})).toBeNull();
    expect(sliceError({ lastError: '   ' })).toBeNull();
  });
});

describe('sliceErrors', () => {
  const slice = (paymentIntentId: string, lastError?: string | null): WithdrawalRefundRes => ({
    paymentIntentId,
    amount: 10,
    status: 'Failed',
    createdAt: '2026-10-01T00:00:00Z',
    lastError,
  });
  const card = { record: { method: 'CardRefund' } };

  it('lists only the slices with a rejection message, in fragment order', () => {
    expect(
      sliceErrors({
        principal: card,
        refunds: [slice('int_a', 'insufficient balance'), slice('int_b', null), slice('int_c', 'card_expired')],
      }),
    ).toEqual([
      { paymentIntentId: 'int_a', message: 'insufficient balance' },
      { paymentIntentId: 'int_c', message: 'card_expired' },
    ]);
  });

  it('is empty when no slice carries a message', () => {
    expect(sliceErrors({ principal: card, refunds: [slice('int_a'), slice('int_b', '  ')] })).toEqual([]);
  });

  it('is empty for missing refunds (pre-#36 responses)', () => {
    expect(sliceErrors({ principal: card, refunds: undefined })).toEqual([]);
    expect(sliceErrors({ principal: card, refunds: null })).toEqual([]);
  });

  it('is always empty for PayNow withdrawals, even with stray slice errors', () => {
    expect(sliceErrors({ principal: { record: { method: 'PayNow' } }, refunds: [slice('int_a', 'rejected')] })).toEqual(
      [],
    );
  });
});

const parked = (method: WithdrawalMethod, status = 'RequireManualIntervention') =>
  ({ status: { status }, record: { method } }) as Parameters<typeof rmiActions>[0];

describe('isParkedCardRefund', () => {
  it('is true only for a card refund in RequireManualIntervention', () => {
    expect(isParkedCardRefund(parked('CardRefund'))).toBe(true);
    expect(isParkedCardRefund(parked('PayNow'))).toBe(false);
    expect(isParkedCardRefund(parked('CardRefund', 'Pending'))).toBe(false);
    expect(isParkedCardRefund(parked('CardRefund', 'Processing'))).toBe(false);
  });
});

describe('rmiActions', () => {
  it('keeps the PayNow alert exactly as before', () => {
    expect(rmiActions(parked('PayNow'))).toEqual({
      forceComplete: true,
      completeManual: false,
      confirmationLines: true,
      chooseActionKey: 'withdrawals.rmi.chooseAction',
    });
  });

  it('swaps force complete for the manual completion on card refunds', () => {
    expect(rmiActions(parked('CardRefund'))).toEqual({
      forceComplete: false,
      completeManual: true,
      confirmationLines: false,
      chooseActionKey: 'withdrawals.rmi.chooseActionCard',
    });
  });

  it('treats a record without a method (pre-#36) as PayNow', () => {
    const legacy = { status: { status: 'RequireManualIntervention' }, record: {} } as Parameters<typeof rmiActions>[0];
    expect(rmiActions(legacy).forceComplete).toBe(true);
  });
});

describe('completeManualI18nPrefix', () => {
  it('uses the hand-paid copy only for a parked card refund', () => {
    expect(completeManualI18nPrefix(parked('CardRefund'))).toBe('withdrawals.completeManual.handPaid');
    expect(completeManualI18nPrefix(parked('CardRefund', 'Pending'))).toBe('withdrawals.completeManual');
    expect(completeManualI18nPrefix(parked('PayNow'))).toBe('withdrawals.completeManual');
  });

  it('every hand-paid key the dialog reads exists in all locales', async () => {
    const { formatStandalone } = await import('$lib/i18n');
    for (const locale of ['en', 'zh', 'ms'] as const)
      for (const key of ['trigger', 'title', 'instructions', 'netLine', 'complete']) {
        const id = `withdrawals.completeManual.handPaid.${key}`;
        expect(formatStandalone(id, { locale, values: { net: 'x' } })).not.toBe(id);
      }
  });
});

describe('withdrawalNet', () => {
  it('is amount minus the recorded fee (withdrawal 0ded0290)', () => {
    expect(withdrawalNet(40, 1.6)).toBe(38.4);
  });

  it('matches zinc for a whole-cent fee', () => {
    expect(withdrawalNet(100, 4)).toBe(96);
  });

  it('is null while the fee is unknown', () => {
    expect(withdrawalNet(40, null)).toBeNull();
    expect(withdrawalNet(40, undefined)).toBeNull();
  });

  it('a disabled fee pays the full amount', () => {
    expect(withdrawalNet(40, 0)).toBe(40);
  });
});

describe('refundProgress', () => {
  const now = new Date('2026-11-13T12:00:00Z');
  const slice = (over: Record<string, unknown> = {}) =>
    ({
      paymentIntentId: 'int_x',
      airwallexRefundId: 'rfd_x',
      amount: 10,
      status: 'Created',
      createdAt: '2026-11-10T18:20:33Z',
      settledAt: null,
      ...over,
    }) as Parameters<typeof refundProgress>[0];

  it('is requested while Airwallex has not been seen to accept it', () => {
    expect(refundProgress(slice(), now)).toEqual({ stage: 'requested', daysWaiting: 2, slow: false });
  });

  it('is accepted when Airwallex says ACCEPTED (any case)', () => {
    expect(refundProgress(slice({ gatewayStatus: 'accepted' }), now).stage).toBe('accepted');
  });

  it('is accepted when an ARN exists even without a recorded status', () => {
    expect(refundProgress(slice({ acquirerReferenceNumber: '74107626314182034471314' }), now).stage).toBe('accepted');
  });

  it('RECEIVED is still only requested', () => {
    expect(refundProgress(slice({ gatewayStatus: 'RECEIVED' }), now).stage).toBe('requested');
  });

  it('flags slow only past the bank-dependent 15-day arrival window', () => {
    const at = (days: number) => new Date(Date.parse('2026-11-10T18:20:33Z') + days * 86400000);
    expect(REFUND_SLOW_DAYS).toBe(15);
    expect(refundProgress(slice(), at(14)).slow).toBe(false);
    expect(refundProgress(slice(), at(REFUND_SLOW_DAYS)).slow).toBe(false);
    expect(refundProgress(slice(), new Date(at(REFUND_SLOW_DAYS).getTime() + 1000)).slow).toBe(true);
    expect(refundProgress(slice(), at(REFUND_SLOW_DAYS + 1)).slow).toBe(true);
  });

  it('settled and failed are terminal with no waiting', () => {
    expect(refundProgress(slice({ status: 'Settled' }), now)).toEqual({
      stage: 'settled',
      daysWaiting: 0,
      slow: false,
    });
    expect(refundProgress(slice({ status: 'Failed' }), now).stage).toBe('failed');
  });

  it('never goes negative or NaN on a bad/future timestamp', () => {
    expect(refundProgress(slice({ createdAt: 'nope' }), now).daysWaiting).toBe(0);
    expect(refundProgress(slice({ createdAt: '2027-01-01T00:00:00Z' }), now).daysWaiting).toBe(0);
  });
});

describe('classifyCreateWithdrawalFailure', () => {
  const zincType = 'https://api.zinc.test/docs/nitroso/zinc/api/v1/insufficient_refundable_pool';

  it('a zinc 4xx with its own message is a rejection carrying that reason', () => {
    expect(classifyCreateWithdrawalFailure({ type: zincType, status: 400, detail: ' Pool too small ' })).toEqual({
      kind: 'rejected',
      reason: 'Pool too small',
    });
  });

  it('5xx is unconfirmed — even with a message (zinc can 500 after committing)', () => {
    expect(classifyCreateWithdrawalFailure({ type: zincType, status: 500, detail: 'boom' })).toEqual({
      kind: 'unconfirmed',
    });
    expect(
      classifyCreateWithdrawalFailure({ status: 500, title: 'An error occurred', type: 'https://tools.ietf.org/x' }),
    ).toEqual({
      kind: 'unconfirmed',
    });
  });

  it('network errors and unreadable bodies (local_* problems) are unconfirmed', () => {
    for (const id of ['local_exception_error', 'local_string_error', 'local_unknown_error']) {
      expect(
        classifyCreateWithdrawalFailure({
          status: 400,
          detail: 'Failed to make withdrawal',
          type: `https://x/v1/${id}`,
        }),
      ).toEqual({ kind: 'unconfirmed' });
    }
  });

  it('a 4xx without its own message, or no problem at all, is unconfirmed', () => {
    expect(classifyCreateWithdrawalFailure({ type: zincType, status: 400, detail: '' })).toEqual({
      kind: 'unconfirmed',
    });
    expect(classifyCreateWithdrawalFailure({ type: zincType, status: 400 })).toEqual({ kind: 'unconfirmed' });
    expect(classifyCreateWithdrawalFailure(null)).toEqual({ kind: 'unconfirmed' });
  });
});

describe('isCreatedWithdrawal', () => {
  it('accepts a body carrying the created withdrawal', () => {
    expect(isCreatedWithdrawal({ id: 'w1', record: {}, status: {} })).toBe(true);
  });

  it('rejects null, empty and malformed bodies', () => {
    for (const v of [null, undefined, '', 'ok', 0, {}, { id: 1 }, { id: '' }, { id: '   ' }, []]) {
      expect(isCreatedWithdrawal(v)).toBe(false);
    }
  });
});
