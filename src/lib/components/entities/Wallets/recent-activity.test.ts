import { describe, expect, it, vi } from 'vitest';
vi.mock('$app/stores', async () => {
  const { readable } = await import('svelte/store');
  return { page: readable({ data: { locale: 'en' } }) };
});
import { activityAmount, activityRow, loadRecentActivity, transactionsHref } from './recent-activity';
import type { Api } from '$lib/api/core/Api';
import type { TransactionPrincipalRes } from '$lib/api/core/data-contracts';

const tx = (transactionType: string, incoming = false, amount = 2): TransactionPrincipalRes => ({
  id: 'transaction/one',
  createdAt: '2026-12-20T02:30:00Z',
  transactionType,
  amount,
  from: incoming ? 'Booking Reserve' : 'Usable Wallet',
  to: incoming ? 'Usable Wallet' : 'Booking Reserve',
});

describe('ledger activity mapping', () => {
  it.each([
    ['Deposit', true, 'topUp'],
    ['BookingRequest', false, 'bookingHeld'],
    ['BookingComplete', false, 'ticketBought'],
    ['BookingCancel', true, 'bookingCancelled'],
    ['BookingRefund', true, 'bookingRefunded'],
    ['BookingDuplicate', true, 'bookingRefunded'],
    ['BookingTerminated', true, 'bookingRefunded'],
    ['WithdrawRequest', false, 'withdrawalRequested'],
    ['WithdrawComplete', false, 'withdrawalCompleted'],
    ['WithdrawCancelled', true, 'withdrawalCancelled'],
    ['WithdrawRejected', true, 'withdrawalRejected'],
    ['WithdrawReturned', true, 'withdrawalReturned'],
    ['DepositFee', false, 'topUpFee'],
    ['WithdrawFee', false, 'withdrawalFee'],
    ['PriorityFee', false, 'priorityFee'],
    ['PriorityFee', true, 'feeRefunded'],
    ['Promotional', true, 'promotionalCredit'],
    ['Transfer', true, 'transfer'],
    ['Transfer', false, 'transfer'],
    ['FutureMovement', false, 'movement'],
  ])('%s incoming=%s maps label, amount sign and colour', (type, incoming, label) => {
    const row = activityRow(tx(type as string, incoming as boolean));
    expect(row.labelKey).toBe(`wallets.activity.${label}`);
    expect(activityAmount(row, 'en')).toBe(`${incoming ? '+' : '-'}S$2.00`);
    expect(row.amountClass).toBe(incoming ? 'text-emerald-700 dark:text-emerald-400' : 'text-foreground');
    expect(row.amountClass).not.toContain('red');
    expect(row.href).toBe('/transactions/transaction%2Fone');
    expect(row.createdAt).toBe('2026-12-20T02:30:00Z');
  });
  it('does not add a sign to a zero-value event', () => {
    const row = activityRow(tx('BookingTerminated', true, 0));
    expect(activityAmount(row, 'en')).toBe('S$0.00');
    expect(row.labelKey).toBe('wallets.activity.bookingEnded');
  });
  it('preserves actual reserve settlement amounts and directions', () => {
    const row = activityRow({ ...tx('WithdrawComplete'), amount: 4.85, from: 'Withdraw Reserve', to: 'Bunny Booker' });
    expect(activityAmount(row, 'en')).toBe('-S$4.85');
  });
  it('links See all to this user with an encoded filter', () => {
    expect(transactionsHref('owner&other')).toBe('/transactions?userId=owner%26other');
  });
});

describe('bounded and scoped activity request', () => {
  it('makes one request for the viewed wallet owner, sorts newest first, and caps at eight', async () => {
    const request = vi.fn().mockResolvedValue({
      ok: true,
      data: Array.from({ length: 10 }, (_, i) => ({
        ...tx('Deposit', true),
        id: `tx-${i}`,
        createdAt: `2026-12-${10 + i}T00:00:00Z`,
      })),
    });
    const result = await loadRecentActivity(
      { vTransactionDetail: request } as unknown as Api,
      'viewed-owner',
      'wallet',
    );
    expect(request).toHaveBeenCalledTimes(1);
    expect(request).toHaveBeenCalledWith(
      '1',
      { userId: 'viewed-owner', WalletId: 'wallet', Limit: 8, Skip: 0 },
      { signal: undefined },
    );
    expect(result).toHaveLength(8);
    expect(result[0].id).toBe('tx-9');
  });
  it('never requests an unscoped list', async () => {
    const request = vi.fn();
    const api = { vTransactionDetail: request } as unknown as Api;
    await expect(loadRecentActivity(api, '', 'wallet')).rejects.toThrow('scope');
    await expect(loadRecentActivity(api, 'owner', '')).rejects.toThrow('scope');
    expect(request).not.toHaveBeenCalled();
  });
  it('rejects a failed response for the local error state', async () => {
    const api = { vTransactionDetail: vi.fn().mockResolvedValue({ ok: false, data: [] }) } as unknown as Api;
    await expect(loadRecentActivity(api, 'owner', 'wallet')).rejects.toThrow('unavailable');
  });
});
