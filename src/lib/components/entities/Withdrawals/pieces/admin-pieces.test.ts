import { describe, expect, it } from 'vitest';
import type { AdminWalletPiecesRes } from '$lib/api/core/data-contracts';
import { adminPiecesView } from './admin-pieces';

const res: AdminWalletPiecesRes = {
  walletId: 'w',
  piecesBroken: false,
  balance: { usable: 10, bookingReserve: 0, withdrawReserve: 2 },
  pieces: [
    {
      id: 'a',
      source: 'Card',
      createdAt: '2026-10-01T00:00:00Z',
      original: 10,
      usable: 8,
      bookingReserve: 0,
      withdrawReserve: 2,
    },
    {
      id: 'b',
      source: 1,
      createdAt: '2026-10-02T00:00:00Z',
      original: 5,
      usable: 5,
      bookingReserve: 0,
      withdrawReserve: 0,
    },
  ],
  movements: [
    {
      id: 'm1',
      lotId: 'a',
      transactionId: 't1',
      from: null,
      to: 'Usable',
      amount: 10,
      createdAt: '2026-10-01T00:00:00Z',
    },
    { id: 'm2', lotId: 'a', transactionId: 't2', from: 0, to: 2, amount: 2, createdAt: '2026-10-03T00:00:00Z' },
  ],
  nextMovementSkip: 100,
};

describe('adminPiecesView', () => {
  it('flattens pieces and movements, accepting enum names or numbers', () => {
    const v = adminPiecesView(res);
    expect(v.pieces.map(p => p.source)).toEqual(['Card', 'PayNow']);
    expect(v.movements.map(m => [m.from, m.to])).toEqual([
      ['—', 'Usable'],
      ['Usable', 'WithdrawReserve'],
    ]);
    expect(v.nextSkip).toBe(100);
    expect(v.broken).toBe(false);
    expect(adminPiecesView({ ...res, piecesBroken: true, nextMovementSkip: null })).toMatchObject({
      broken: true,
      nextSkip: null,
    });
  });
});
