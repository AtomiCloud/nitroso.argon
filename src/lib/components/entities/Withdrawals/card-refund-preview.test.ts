import { describe, expect, it } from 'vitest';
import { fragmentCardLabel, parseCardRefundPreview, previewFailure } from './card-refund-preview';

const t = (key: string, v?: Record<string, string | number>) =>
  ({
    'withdrawals.sheet.cardName': `${v?.brand} ending ${v?.last4}`,
    'withdrawals.sheet.cardVia': `${v?.brand} via ${v?.wallet}`,
    'withdrawals.pieces.cardUnknown': 'Card',
  })[key] ?? key;
const frag = (over: Record<string, unknown> = {}): Record<string, unknown> => ({
  paymentId: 'a94abb2a-57d8-41e8-a220-450b706ddcf9',
  paymentRef: 'A94ABB2A',
  topUpAt: '2026-12-22T06:05:28Z',
  amount: 15,
  card: { brand: 'visa', last4: '4242' },
  via: null,
  ...over,
});
const res = (over: Record<string, unknown> = {}) => ({
  withdrawalId: '3bf0cb19-70a2-459c-a98e-ac442f8e0521',
  gross: 60,
  fee: 1.5,
  net: 58.5,
  fragments: [frag()],
  ...over,
});

describe('card refund preview', () => {
  it('accepts zinc answer and refuses a partial one', () => {
    expect(parseCardRefundPreview(res())).not.toBeNull();
    expect(parseCardRefundPreview(res({ fragments: [] }))).toBeNull();
    expect(parseCardRefundPreview(res({ net: 'x' }))).toBeNull();
    expect(parseCardRefundPreview(res({ fragments: [frag({ topUpAt: 'nope' })] }))).toBeNull();
    expect(parseCardRefundPreview(res({ fragments: [frag({ amount: 0 })] }))).toBeNull();
    expect(parseCardRefundPreview(null)).toBeNull();
  });
  it('names the card, a phone wallet, or nothing when the card is not stored', () => {
    expect(fragmentCardLabel(frag() as never, t)).toBe('Visa ending 4242');
    expect(fragmentCardLabel(frag({ via: 'googlepay', card: { brand: 'visa', last4: '9999' } }) as never, t)).toBe(
      'Visa via Google Pay',
    );
    expect(fragmentCardLabel(frag({ card: null }) as never, t)).toBe('');
  });
  it('tells a short pool, a missing route and any other problem apart', () => {
    expect(
      previewFailure({
        type: 'https://x/problems/insufficient_refundable_pool',
        status: 409,
        data: { required: 20, available: 5 },
      }),
    ).toEqual({ kind: 'pool', required: 20, available: 5 });
    expect(previewFailure({ status: 404 })).toEqual({ kind: 'missing' });
    expect(previewFailure({ type: 'https://x/problems/refund_gateway_unavailable', status: 503 }).kind).toBe('other');
  });
});
