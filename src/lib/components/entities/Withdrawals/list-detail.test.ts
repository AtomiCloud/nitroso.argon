import { describe, expect, it, vi } from 'vitest';
import { loadListDetail, type ListApi } from './list-detail';

const detailBody = (id: string, over: Record<string, unknown> = {}) => ({
  principal: {
    id,
    status: { status: 'Pending' },
    record: { amount: 40, method: 'PayNow', payNowNumber: '91234567' },
    createAt: '2026-12-22T00:00:00Z',
  },
  user: { id: 'user-1', username: 'testuser' },
  wallet: { id: 'wallet-1', usable: 10, withdrawReserve: 40, bookingReserve: 0 },
  refunds: [] as unknown[],
  ...over,
});

describe('loadListDetail (the on-demand PayNow-card check of one expanded row)', () => {
  const api = (over: Partial<ListApi> = {}): ListApi => ({
    detail: async id => ({ data: detailBody(id) }),
    refundable: async () => ({ data: { pool: 30, windowDays: 180 } }),
    preview: async () => {
      throw new Error('not expected');
    },
    ...over,
  });

  it('old-style PayNow Pending: reads the pool and warns when card money could carry part of it', async () => {
    const r = await loadListDetail(api(), 'w1');
    expect(r.withdrawal.user.id).toBe('user-1');
    expect(r.check).toMatchObject({ cardShare: 40 - 20, pool: 30 });
  });

  it('a failed pool read leaves no warning but does not fail the row', async () => {
    const r = await loadListDetail(
      api({
        refundable: async () => {
          throw new Error('boom');
        },
      }),
      'w1',
    );
    expect(r.check).toBeNull();
  });

  it('a failed or odd detail read fails', async () => {
    await expect(
      loadListDetail(
        api({
          detail: async () => {
            throw new Error('boom');
          },
        }),
        'w1',
      ),
    ).rejects.toThrow();
    await expect(loadListDetail(api({ detail: async () => ({ data: detailBody('other') }) }), 'w1')).rejects.toThrow();
    await expect(
      loadListDetail(api({ detail: async () => ({ data: { principal: { id: 'w1' } } }) }), 'w1'),
    ).rejects.toThrow();
  });

  it('a Pieces withdrawal reads nothing extra', async () => {
    const pieces = detailBody('w1', { legs: [] });
    (pieces.principal as Record<string, unknown>).flow = 'Pieces';
    const refundable = vi.fn();
    const r = await loadListDetail(api({ detail: async () => ({ data: pieces }), refundable }), 'w1');
    expect(refundable).not.toHaveBeenCalled();
    expect(r.check).toBeNull();
    expect(r.preview).toBeNull();
  });

  it('old-style card refund Pending reads the exact preview', async () => {
    const body = detailBody('w1');
    (body.principal.record as Record<string, unknown>).method = 'CardRefund';
    const preview = vi.fn(async () => ({
      data: {
        withdrawalId: 'w1',
        gross: 40,
        fee: 0,
        net: 40,
        fragments: [
          {
            paymentId: 'p',
            paymentRef: 'r',
            topUpAt: '2026-12-01T00:00:00Z',
            amount: 40,
            card: { brand: 'visa', last4: '4242' },
            source: 'card',
          },
        ],
      },
    }));
    const r = await loadListDetail(api({ detail: async () => ({ data: body }), preview }), 'w1');
    expect(preview).toHaveBeenCalledOnce();
    expect(r.preview?.fragments).toHaveLength(1);
  });
});
