import { beforeAll, describe, expect, it } from 'vitest';
import { get } from 'svelte/store';
import { _, locale, waitLocale } from 'svelte-i18n';
import '$lib/i18n';
import type { WithdrawalQuoteRes, WithdrawalSourcesRes } from '$lib/api/core/data-contracts';
import { createPiecesMockFetch } from '$lib/api/pieces-mock/server';
import { LOT, sampleCardLeg, samplePrincipal, sampleWithdrawal } from '$lib/api/pieces-mock/fixtures';
import { ALL_CARDS_SOURCE, hasAllCards, parseSourceQuote, parseSources, sourceRows } from './sources';
import { boxMuted, boxTitle, refundCardTitle, sourceBoxes, splitLines, type Translate } from './sheet';
import { buildStatusView, refundLines } from '../status-view';

/**
 * zinc #125: the withdraw sheet is TWO choices ("Back to card" over every card, PayNow), the card quote's
 * breakdown is shown before confirm, and the status page has one line per card refund. Older zinc (no
 * `allCards`) keeps today's one-box-per-card screen.
 */

const base = {
  syncedAt: '2026-12-20T02:00:00Z',
  verified: true,
  feeSpec: { percentage: 4, flatAmount: 0, cap: null as number | null },
  sources: [
    { key: 'card:fp_a', kind: 'card', card: { brand: 'visa', last4: '0008' }, available: 5, verified: true },
    {
      key: 'wallet:googlepay:visa',
      kind: 'card',
      card: { brand: 'visa', last4: null as string | null },
      via: 'googlepay',
      available: 10,
      verified: true,
    },
    { key: 'paynow', kind: 'paynow', available: 2, verified: true, reasons: ['paynow_deposit'] },
  ],
};
const allCards = {
  key: 'card',
  kind: 'card',
  card: { brand: null as string | null, last4: null as string | null },
  available: 15,
  verified: true,
  availableUntil: '2027-06-13T03:00:00Z',
  topUpCount: 3,
};

let t: Translate;
beforeAll(async () => {
  locale.set('en');
  await waitLocale('en');
  t = (key, values) => get(_)(key, { values });
});

describe('the sources listing with Back to card', () => {
  it('is two rows, Back to card then PayNow, when zinc sends allCards', () => {
    const parsed = parseSources({ ...base, allCards })!;
    expect(parsed).not.toBeNull();
    expect(hasAllCards(parsed)).toBe(true);
    const rows = sourceRows(parsed);
    expect(rows.map(r => [r.key, r.available])).toEqual([
      [ALL_CARDS_SOURCE, 15],
      ['paynow', 2],
    ]);
    const [card, payNow] = sourceBoxes(rows, parsed);
    expect(card.all).toBe(true);
    expect(boxTitle(card, t)).toBe('Back to card');
    expect(boxMuted(card, t, 'en', 'Asia/Singapore')).toBe('Goes back to the cards you paid with');
    expect(boxTitle(payNow, t)).toBe('PayNow');
    expect(boxMuted(payNow, t, 'en', 'Asia/Singapore')).toBe('Paid to your bank');
  });

  it('falls back to one box per card on an older zinc (no allCards)', () => {
    const parsed = parseSources(base)!;
    expect(hasAllCards(parsed)).toBe(false);
    expect(sourceRows(parsed).map(r => r.key)).toEqual(['card:fp_a', 'wallet:googlepay:visa', 'paynow']);
    expect(sourceBoxes(sourceRows(parsed), parsed).some(b => b.all)).toBe(false);
  });

  it('refuses a malformed allCards row (nothing is picked from a listing it cannot trust)', () => {
    expect(parseSources({ ...base, allCards: { ...allCards, key: 'card:fp_a' } })).toBeNull();
    expect(parseSources({ ...base, allCards: { ...allCards, kind: 'paynow' } })).toBeNull();
    expect(parseSources({ ...base, allCards: { ...allCards, available: -1 } })).toBeNull();
    expect(parseSources({ ...base, allCards: null })).not.toBeNull();
  });
});

const quote = (over: Partial<WithdrawalQuoteRes> = {}): WithdrawalQuoteRes => ({
  quoteHash: 'h',
  expiresAt: '2026-12-20T02:10:00Z',
  syncedAt: '2026-12-20T02:00:00Z',
  verified: true,
  feeSpec: base.feeSpec,
  cardLegs: [
    {
      lotId: 'a',
      card: { brand: 'visa', last4: '0008' },
      pieceCreatedAt: '2026-12-18T03:00:00Z',
      gross: 5,
      fee: 0,
      net: 5,
      absorbedByFee: false,
      verified: true,
      via: null,
      refundUntil: '2027-06-13T03:00:00Z',
      paymentRef: 'ABCDEF01',
    },
    {
      lotId: 'b',
      card: { brand: 'visa', last4: '2267' },
      pieceCreatedAt: '2026-12-19T03:00:00Z',
      gross: 3,
      fee: 0.32,
      net: 2.68,
      absorbedByFee: false,
      verified: true,
      via: 'googlepay',
    },
  ],
  payNowLeg: null,
  totalGross: 8,
  totalFee: 0.32,
  totalNet: 7.68,
  needsPayNowDetails: false,
  source: { key: 'card', kind: 'card', card: { brand: null, last4: null } },
  ...over,
});

describe('the Back to card breakdown (shown before confirm)', () => {
  it('lists every payment refunded with what lands on its card, labelled like the boxes', () => {
    const q = parseSourceQuote(quote(), { source: 'card', amount: 8 })!;
    expect(q).not.toBeNull();
    const lines = splitLines(q);
    expect(lines.map(l => [l.net, refundCardTitle(l, t), l.topUpAt])).toEqual([
      [5, 'Visa ending 0008', '2026-12-18T03:00:00Z'],
      [2.68, 'Visa via Google Pay', '2026-12-19T03:00:00Z'],
    ]);
    // the lines add up to what the customer receives
    expect(lines.reduce((a, l) => a + Math.round(l.net * 100), 0)).toBe(768);
    // a wallet payment's last4 is a device token's: never shown even if an older zinc sends it
    expect(lines[1].last4).toBe('');
    expect(lines[0].refundUntil).toBe('2027-06-13T03:00:00Z');
  });

  it('keeps a leg the fee swallowed as a marked line, so grosses, fees and nets still add up', () => {
    // cards A S$30 + Google Pay B S$0.10, fee 0.75: zinc takes the fee newest leg first, B is swallowed whole
    const q = quote({ totalGross: 30.1, totalFee: 0.75, totalNet: 29.35 });
    q.cardLegs[0] = { ...q.cardLegs[0], gross: 30, fee: 0.65, net: 29.35 };
    q.cardLegs[1] = { ...q.cardLegs[1], gross: 0.1, fee: 0.1, net: 0, absorbedByFee: true };
    const lines = splitLines(q);
    expect(lines.map(l => [l.lotId, l.absorbed])).toEqual([
      ['a', false],
      ['b', true],
    ]);
    const sum = (f: (l: (typeof lines)[number]) => number) => lines.reduce((a, l) => a + Math.round(f(l) * 100), 0);
    expect([sum(l => l.gross), sum(l => l.fee), sum(l => l.net)]).toEqual([3010, 75, 2935]);
  });

  it('works on a quote from an older zinc without via / refundUntil', () => {
    const q = quote();
    q.cardLegs = q.cardLegs.map(({ via: _v, refundUntil: _r, paymentRef: _p, ...l }) => l);
    const lines = splitLines(q);
    expect(lines.map(l => refundCardTitle(l, t))).toEqual(['Visa ending 0008', 'Visa ending 2267']);
    expect(lines[0].refundUntil).toBeNull();
  });
});

describe('the status page with two card refunds', () => {
  const withdrawal = (status: string, legs: [string, string]) =>
    sampleWithdrawal(
      samplePrincipal(
        'eeeeeeee-0000-4000-8000-000000000125',
        { source: { key: 'card', kind: 'card', card: { brand: null, last4: null } }, status: { status } },
        { gross: 8, phone: null },
      ),
      [
        sampleCardLeg({
          id: 'leg-a',
          status: legs[0] as never,
          gross: 5,
          fee: 0,
          net: 5,
          card: { brand: 'visa', last4: '0008' },
          via: null,
          topUpAt: '2026-12-18T03:00:00Z',
          paymentRef: 'ABCDEF01',
          slices: [{ lotId: LOT.card, amount: 5, source: 'Card', pieceCreatedAt: '2026-12-18T03:00:00Z' }],
        }),
        sampleCardLeg({
          id: 'leg-b',
          status: legs[1] as never,
          gross: 3,
          fee: 0.32,
          net: 2.68,
          card: { brand: 'visa', last4: null as string | null },
          via: 'googlepay',
          topUpAt: '2026-12-19T03:00:00Z',
          slices: [{ lotId: LOT.gpay1, amount: 3, source: 'Card', pieceCreatedAt: '2026-12-19T03:00:00Z' }],
        }),
      ],
    );

  it('has one line per refund, each with its own card, amount and state', () => {
    const v = buildStatusView(withdrawal('Processing', ['Completed', 'Processing']));
    expect(v.refunds.map(r => [refundCardTitle(r, t), r.amount, r.state, r.topUpAt, r.paymentRef])).toEqual([
      ['Visa ending 0008', 5, 'done', '2026-12-18T03:00:00Z', 'ABCDEF01'],
      ['Visa via Google Pay', 2.68, 'sending', '2026-12-19T03:00:00Z', null],
    ]);
  });

  it('maps every leg state the customer can see', () => {
    expect(refundLines(withdrawal('Pending', ['Pending', 'Pending']), 'pending').map(r => r.state)).toEqual([
      'pending',
      'pending',
    ]);
    expect(refundLines(withdrawal('Processing', ['Failed', 'ReturnedToWallet']), 'inFlight').map(r => r.state)).toEqual(
      ['failed', 'back'],
    );
  });

  it('shows no refund lines for a rejected or cancelled withdrawal, nor for one card', () => {
    expect(buildStatusView(withdrawal('Rejected', ['Cancelled', 'Cancelled'])).refunds).toEqual([]);
    expect(buildStatusView(withdrawal('Cancel', ['Cancelled', 'Cancelled'])).refunds).toEqual([]);
    const one = sampleWithdrawal(
      samplePrincipal('eeeeeeee-0000-4000-8000-000000000126', {
        source: { key: 'card:visa-4242', kind: 'card', card: { brand: 'visa', last4: '4242' } },
      }),
      [sampleCardLeg()],
    );
    expect(buildStatusView(one).refunds).toEqual([]);
  });
});

describe('the in-browser mock (VITE_PIECES_MOCK=twoChoices)', () => {
  it('offers Back to card and splits a card quote over the plain card and Google Pay', async () => {
    const f = createPiecesMockFetch({ scenario: 'twoChoices' });
    const sources = (await (await f('/api/v1.0/Withdrawal/sources')).json()) as WithdrawalSourcesRes;
    expect(parseSources(sources)).not.toBeNull();
    expect(sources.allCards?.available).toBe(45);
    const res = await f('/api/v1.0/Withdrawal/quote', {
      method: 'POST',
      body: JSON.stringify({ source: 'card', amount: 35 }),
    });
    const q = parseSourceQuote(await res.json(), { source: 'card', amount: 35 })!;
    expect(q).not.toBeNull();
    expect(splitLines(q).map(l => [l.gross, refundCardTitle(l, t)])).toEqual([
      [30, 'Visa ending 4242'],
      [5, 'Visa via Google Pay'],
    ]);
  });
});
