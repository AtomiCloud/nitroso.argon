import { beforeAll, describe, expect, it, vi } from 'vitest';

// The i18n `lang` store derives from SvelteKit's `page` store, which only exists inside a request.
vi.mock('$app/stores', async () => {
  const { readable } = await import('svelte/store');
  return { page: readable({ data: { locale: 'en' } }), navigating: readable(null), updated: readable(false) };
});

import { waitLocale } from 'svelte-i18n';
import { formatMoney } from '$lib/i18n';
import { WID, WITHDRAWALS, failedPayout } from '$lib/api/pieces-mock/fixtures';
import LegCard from './LegCard.svelte';
import QuotePanel from './QuotePanel.svelte';
import type { QuoteState } from './quote';
import { quoteView } from './quote';
import { computeQuote } from '$lib/api/pieces-mock/server';
import { FEE_SPEC, LOT, SCENARIOS } from '$lib/api/pieces-mock/fixtures';

const money = (n: number) => formatMoney(n, 'en');
type Renderable = { render(props: Record<string, unknown>): { html: string } };
const render = (c: unknown, props: Record<string, unknown>) => (c as Renderable).render(props).html;

beforeAll(async () => {
  await waitLocale('en');
});

const failedWithErrors = () => {
  const w = WITHDRAWALS[WID.cardFailed]();
  w.legs![1].payout = failedPayout;
  w.legs![1].status = 'Failed';
  w.legs![1].definitivelyFailed = true;
  return w;
};

describe('rendered leg card', () => {
  it('customer HTML never contains admin diagnostics or lastError text', () => {
    const w = failedWithErrors();
    for (const leg of w.legs!) {
      const html = render(LegCard, { withdrawal: w, leg, admin: false });
      expect(html).not.toContain('ADMIN-ONLY');
      expect(html).not.toContain('tr_sample_1');
      expect(html).not.toContain('beneficiary bank');
      expect(html).not.toContain('data-testid="leg-diagnostics"');
    }
  });

  it('admin HTML shows the failure text', () => {
    const w = failedWithErrors();
    const html = w.legs!.map(leg => render(LegCard, { withdrawal: w, leg, admin: true })).join('\n');
    expect(html).toContain('card scheme declined');
    expect(html).toContain('beneficiary bank rejected');
    expect(html).toContain('data-testid="leg-diagnostics"');
  });

  it('shows card label, amounts and each PayNow leg receipt link', () => {
    const w = WITHDRAWALS[WID.completed]();
    const card = render(LegCard, { withdrawal: w, leg: w.legs![0], admin: false });
    expect(card).toContain('Visa •••• 4242');
    expect(card).toContain(money(20.0));
    const pn = render(LegCard, { withdrawal: w, leg: w.legs![1], admin: false });
    expect(pn).toContain('https://example.com/receipt.pdf');
    expect(pn).toContain(money(24.85));
    expect(pn).toContain(money(1.15));
  });

  it('flags an absorbed leg', () => {
    const w = WITHDRAWALS[WID.mixed]();
    const leg = { ...w.legs![1], absorbedByFee: true, net: 0, status: 'Skipped' as const };
    expect(render(LegCard, { withdrawal: w, leg, admin: false })).toContain('data-testid="leg-absorbed"');
  });

  it('#481: a slice line reads "amount · source · date", with both separators', () => {
    const w = WITHDRAWALS[WID.mixed]();
    const card = w.legs!.find(l => l.rail === 'Card')!;
    expect(card.slices).toEqual([
      expect.objectContaining({ amount: 20, source: 'Card', pieceCreatedAt: '2026-10-01T09:30:00Z' }),
    ]);
    for (const admin of [true, false]) {
      const html = render(LegCard, { withdrawal: w, leg: card, admin });
      const open = html.indexOf('<li>');
      const li = html.slice(open, html.indexOf('</li>', open));
      // what stands before the date, then the date a person reads (EventTime's hidden sizing copy is not shown)
      const shownDate = /<time[^>]*>([^<]*)<\/time>/.exec(li)?.[1];
      expect(typeof shownDate, 'a date on screen').toBe('string');
      const beforeDate = li.slice(0, li.indexOf('<span class="event-time')).replace(/<[^>]+>/g, '');
      expect(`${beforeDate.trimEnd()} ${shownDate.trim()}`).toBe(`${money(20)} · Card · 1 Oct 2026`);
    }
  });
});

describe('rendered quote panel', () => {
  const ready = (
    picks: { lotId: string; amount: number }[],
    scenario: keyof typeof SCENARIOS,
  ): { state: QuoteState; key: string } => {
    const s = SCENARIOS[scenario];
    const r = computeQuote({
      pieces: s.pieces,
      feeSpec: scenario === 'unverified' ? FEE_SPEC : s.feeSpec,
      picks,
      verified: s.verified,
    });
    if (!('quote' in r)) throw new Error('quote failed');
    const key = picks.map(p => `${p.lotId}:${Math.round(p.amount * 100)}`).join('|');
    return { state: { status: 'ready', quote: r.quote, picksKey: key, problem: null }, key };
  };

  it('shows card lines, PayNow line, fee and You receive straight from the quote', () => {
    const { state, key } = ready(
      [
        { lotId: LOT.card, amount: 20 },
        { lotId: LOT.payNow, amount: 26 },
      ],
      'mixed',
    );
    const html = render(QuotePanel, { state, picksKey: key, now: new Date() });
    expect(html).toContain('Refund to Visa •••• 4242');
    expect(html).toContain(money(20.0));
    expect(html).toContain('PayNow payout');
    expect(html).toContain(money(24.85));
    expect(html).toContain(money(1.15));
    expect(html).toContain(money(44.85));
    expect(quoteView((state as unknown as { quote: never }).quote).totalNet).toBe(44.85);
  });

  it('a quote for other picks is not shown as current', () => {
    const { state } = ready([{ lotId: LOT.card, amount: 20 }], 'mixed');
    const html = render(QuotePanel, { state, picksKey: 'something-else', now: new Date() });
    expect(html).toContain('data-testid="quote-loading"');
    expect(html).not.toContain('data-testid="quote-total"');
  });

  it('shows the unverified note, the expired note and an error state', () => {
    const { state, key } = ready([{ lotId: LOT.card, amount: 10 }], 'unverified');
    expect(render(QuotePanel, { state, picksKey: key, now: new Date() })).toContain('data-testid="quote-unverified"');
    expect(render(QuotePanel, { state, picksKey: key, now: new Date(Date.now() + 3_600_000) })).toContain(
      'data-testid="quote-expired"',
    );
    const err: QuoteState = {
      status: 'error',
      quote: null,
      picksKey: key,
      problem: { status: 400, type: 'https://api.example.test/problems/amount_exceeds_available' },
    };
    expect(render(QuotePanel, { state: err, picksKey: key })).toContain('more than is available');
  });

  it('absorbed legs read "Covered by the fee"', () => {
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
    const key = `${LOT.card}:1000|${LOT.tiny}:2`;
    const html = render(QuotePanel, {
      state: { status: 'ready', quote: r.quote, picksKey: key, problem: null },
      picksKey: key,
      now: new Date(),
    });
    expect(html).toContain('Covered by the fee');
  });
});
