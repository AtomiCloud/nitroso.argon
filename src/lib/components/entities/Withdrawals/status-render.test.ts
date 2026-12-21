import { beforeAll, describe, expect, it, vi } from 'vitest';

// The i18n `lang` store derives from SvelteKit's `page` store, which only exists inside a request.
vi.mock('$app/stores', async () => {
  const { readable } = await import('svelte/store');
  return { page: readable({ data: { locale: 'en' } }), navigating: readable(null), updated: readable(false) };
});
vi.mock('$app/navigation', () => ({ invalidateAll: vi.fn(() => Promise.resolve()) }));

import { waitLocale } from 'svelte-i18n';
import type { WithdrawalRes } from '$lib/api/core/data-contracts';
import { WID, WITHDRAWALS, failedPayout } from '$lib/api/pieces-mock/fixtures';
import CustomerWithdrawalStatus from './CustomerWithdrawalStatus.svelte';

type Renderable = { render(props: Record<string, unknown>): { html: string } };
const render = (w: WithdrawalRes, currentUserId: string | null = null, stalled = false) =>
  (CustomerWithdrawalStatus as unknown as Renderable).render({ withdrawal: w, currentUserId, stalled }).html;

beforeAll(async () => {
  await waitLocale('en');
});

const refused = () => {
  const w = WITHDRAWALS[WID.singleReturned]();
  w.principal.status = { status: 'Completed' } as never;
  const [a, b] = w.legs!;
  // the whole 30 went back: both legs refused
  w.legs = [
    {
      ...a,
      status: 'ReturnedToWallet',
      gross: 20,
      fee: 0,
      net: 20,
      definitivelyFailed: true,
      refund: { ...b.refund!, amount: 20 },
    },
    b,
  ];
  return w;
};

describe('customer status page', () => {
  it('a card refund in flight: amount, steps, "Updating automatically", no receipt button', () => {
    const w = WITHDRAWALS[WID.singleCard]();
    w.principal.status = { status: 'Processing' } as never;
    w.legs![0].status = 'Processing';
    const html = render(w);
    expect(html).toContain('data-testid="status-amount"');
    expect(html).toContain('S$');
    expect(html).toContain('19.50');
    expect(html).toContain('Refund on its way');
    expect(html).toContain('data-testid="live-hint"');
    expect(html).toContain('Updating automatically');
    expect(html).toContain('Requested');
    expect(html).toContain('Sending the refund');
    expect(html).toContain('Back on your card');
    expect(html).toContain('AIRWALLEX');
    expect(html).not.toContain('data-testid="receipt-link"');
    expect(html).not.toContain('data-testid="withdraw-by-paynow"');
  });

  it('a stalled poller: no "Updating automatically", it says it is checking', () => {
    const w = WITHDRAWALS[WID.singleCard]();
    w.principal.status = { status: 'Processing' } as never;
    w.legs![0].status = 'Processing';
    const html = render(w, null, true);
    expect(html).not.toContain('data-testid="live-hint"');
    expect(html).not.toContain('Updating automatically');
    expect(html).toContain('data-testid="live-stalled-hint"');
    expect(html).toMatch(/re checking on it/);
  });

  it('PayNow in flight shows the beneficiary, the fee rows and a disabled receipt placeholder', () => {
    const w = WITHDRAWALS[WID.singlePayNow]();
    w.principal.status = { status: 'Processing' } as never;
    w.legs![0].status = 'Processing';
    w.legs![0].payout = {
      ...failedPayout,
      gatewayStatus: 'PROCESSING',
      transferId: 'tr_live',
      confirmationNumber: 'tr_live',
      definitivelyFailed: false,
      lastError: null,
    };
    const html = render(w);
    expect(html).toContain('Sending to your bank');
    expect(html).toContain('TAN AH KOW');
    expect(html).toContain('+65 9123 4567');
    expect(html).toContain('S$26.00');
    expect(html).toContain('S$1.15');
    expect(html).toContain('S$24.85');
    expect(html).toContain('data-testid="receipt-pending"');
    expect(html).toContain('Receipt ready once paid');
  });

  it('a paid PayNow withdrawal has the receipt link and no live line', () => {
    const html = render(WITHDRAWALS[WID.completed]());
    expect(html).toContain('https://example.com/receipt.pdf');
    expect(html).toContain('data-testid="receipt-link"');
    expect(html).not.toContain('data-testid="live-hint"');
    expect(html).toContain('Done · no action needed');
  });

  it('a refused card: money back in wallet and a "Withdraw by PayNow" link to the withdrawals page', () => {
    const html = render(refused());
    expect(html).toContain('Card refused');
    expect(html).toContain('Fee refunded, money back in wallet');
    expect(html).toContain('data-testid="withdraw-by-paynow"');
    expect(html).toContain('href="/withdrawals"');
    expect(html).toContain('Withdraw S$30.00 by PayNow');
    expect(html).toContain('Needs your choice');
  });

  it('cancelled and rejected say the money is back', () => {
    const w = WITHDRAWALS[WID.payNowOnly]();
    for (const status of ['Cancel', 'Rejected']) {
      w.principal.status = { status } as never;
      const html = render(w);
      expect(html).toContain('Your money is back in your wallet');
      expect(html).toContain('S$26.00');
    }
  });

  it('customer HTML never shows admin diagnostics, errors, transfer ids or gateway words', () => {
    const w = WITHDRAWALS[WID.cardFailed]();
    w.legs![1].payout = failedPayout;
    w.legs![1].status = 'Failed';
    w.legs![1].definitivelyFailed = true;
    for (const x of [w, WITHDRAWALS[WID.completed](), refused()]) {
      const html = render(x);
      expect(html).not.toContain('ADMIN-ONLY');
      expect(html).not.toContain('tr_sample_1');
      expect(html).not.toContain('beneficiary bank');
      expect(html).not.toContain('card scheme declined');
      expect(html).not.toContain('data-testid="leg-diagnostics"');
      expect(html).not.toContain('Last error');
    }
  });

  it('legacy withdrawals render from the principal alone', () => {
    const html = render(WITHDRAWALS[WID.legacy]());
    expect(html).toContain('data-testid="withdrawal-status"');
    expect(html).toContain('Waiting for approval');
    expect(html).toContain('S$10.00');
  });

  it('Cancel is offered to the owner of a Pending Pieces withdrawal only', () => {
    const w = WITHDRAWALS[WID.payNowOnly]();
    expect(render(w, w.user.id)).toContain('data-testid="status-cancel"');
    expect(render(w, 'someone-else')).not.toContain('data-testid="status-cancel"');
    expect(render(w, null)).not.toContain('data-testid="status-cancel"');
  });

  it('the PayNow details form is offered while the withdrawal can still take them', () => {
    expect(render(WITHDRAWALS[WID.payNowOnly]())).toContain('data-testid="pending-details"');
    expect(render(WITHDRAWALS[WID.detailsRequired]())).toContain('data-testid="pending-details"');
    expect(render(WITHDRAWALS[WID.completed]())).not.toContain('data-testid="pending-details"');
  });
});

describe('legacy withdrawals completed by hand', () => {
  it('still show the uploaded receipt and the note to the customer', () => {
    const w = WITHDRAWALS[WID.legacy]();
    w.principal.status = { status: 'Completed' } as never;
    w.principal.complete = {
      completedAt: '2026-12-02T03:00:00Z',
      note: 'Paid by hand',
      receipt: 'https://example.com/manual.png',
    } as never;
    const html = render(w);
    expect(html).toContain('data-testid="status-manual-proof"');
    expect(html).toContain('Paid by hand');
    expect(html).toContain('https://example.com/manual.png');
    expect(render(WITHDRAWALS[WID.legacy]())).not.toContain('status-manual-proof');
  });
});

describe('a refused card that is still returning', () => {
  it('does not show a wallet total of S$0.00', () => {
    const w = WITHDRAWALS[WID.singleCard]();
    w.principal.status = { status: 'Processing' } as never;
    w.principal.manualReason = 'card_refund_returning';
    w.legs![0].status = 'Failed';
    w.legs![0].definitivelyFailed = true;
    const html = render(w);
    expect(html).toContain('Putting your money back in your wallet');
    expect(html).toContain('on its way');
    expect(html).not.toContain('S$0.00');
    expect(html).not.toContain('data-testid="withdraw-by-paynow"');
  });
});
