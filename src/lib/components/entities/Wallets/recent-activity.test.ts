import { describe, expect, it, vi } from 'vitest';
import { waitLocale } from 'svelte-i18n';
vi.mock('$app/stores', async () => {
  const { readable } = await import('svelte/store');
  return { page: readable({ data: { locale: 'en' } }) };
});
import { activityAmount, activityLabel, activityRow, loadRecentActivity, transactionsHref } from './recent-activity';
import type { Api } from '$lib/api/core/Api';
import type { TransactionPrincipalRes } from '$lib/api/core/data-contracts';
import { walletLifecycles } from '../../../../../tests/fixtures/wallet-movements';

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
  it('shows reserve settlements as neutral information without another debit', () => {
    const row = activityRow({ ...tx('WithdrawComplete'), amount: 4.85, from: 'Withdraw Reserve', to: 'Bunny Booker' });
    expect(activityAmount(row, 'en')).toBe('S$4.85');
    expect(row.amountClass).toBe('text-muted-foreground');
  });
  it.each(walletLifecycles)('$name changes the usable balance only once', ({ rows, amounts, effects }) => {
    expect(rows.map(row => activityAmount(activityRow(row), 'en'))).toEqual(amounts);
    expect(rows.map(row => activityRow(row).balanceEffect)).toEqual(effects);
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

describe('movement sources and icons', () => {
  it.each([
    ['card', '5624', 'Top up · Visa ending 5624', 'card'],
    ['googlepay', '2246', 'Top up · Google Pay (Visa)', 'wallet'],
    ['pay_now', null, 'Top up · PayNow', 'paynow'],
    ['unknown', null, 'Top up', 'topup'],
  ])('describes stored %s payment facts', async (paymentMethod, cardLast4, label, icon) => {
    await waitLocale('en');
    const row = activityRow({
      ...tx('Deposit', true),
      sourceKind: 'Payment',
      sourceId: 'payment',
      paymentMethod,
      cardBrand: 'visa',
      cardLast4,
    });
    expect(activityLabel(row, 'en')).toBe(label);
    expect(row.icon).toBe(icon);
    expect(row.href).toBe('/transactions/transaction%2Fone');
  });
  it.each([
    [null, null, 'Top up · Google Pay'],
    ['visa', null, 'Top up · Google Pay (Visa)'],
    [null, '0008', 'Top up · Google Pay'],
  ])('does not invent missing card details (%s / %s)', async (cardBrand, cardLast4, label) => {
    await waitLocale('en');
    expect(
      activityLabel(
        activityRow({
          ...tx('Deposit', true),
          sourceKind: 'Payment',
          paymentMethod: 'googlepay',
          cardBrand,
          cardLast4,
        }),
        'en',
      ),
    ).toBe(label);
  });
  it('uses the stored card method for Apple Pay payments normalized by zinc', async () => {
    await waitLocale('en');
    const row = activityRow({
      ...tx('Deposit', true),
      sourceKind: 'Payment',
      paymentMethod: 'card',
      cardBrand: 'visa',
      cardLast4: '5624',
    });
    expect(activityLabel(row, 'en')).toBe('Top up · Visa ending 5624');
    expect(row.icon).toBe('card');
  });
  it.each(['WithdrawCancelled', 'WithdrawRejected', 'WithdrawReturned'])(
    '%s uses the return icon for money restored to usable',
    type => {
      expect(activityRow({ ...tx(type, true), from: 'Withdraw Reserve' }).icon).toBe('refund');
    },
  );
  it.each([
    ['en', 'Top up · Visa ending 5624'],
    ['zh', '充值 · Visa 尾号 5624'],
    ['ms', 'Tambah nilai · Visa berakhir dengan 5624'],
  ] as const)('localizes card labels in %s', async (locale, label) => {
    await waitLocale(locale);
    const row = activityRow({
      ...tx('Deposit', true),
      sourceKind: 'Payment',
      paymentMethod: 'card',
      cardBrand: 'visa',
      cardLast4: '5624',
    });
    expect(activityLabel(row, locale)).toBe(label);
  });
  it('keeps old zinc labels and links and ignores unrelated payment fields', async () => {
    await waitLocale('en');
    expect(activityLabel(activityRow(tx('Deposit', true)), 'en')).toBe('Top up');
    const row = activityRow({
      ...tx('BookingRefund', true),
      sourceKind: 'Booking',
      sourceId: 'booking',
      paymentMethod: 'googlepay',
      cardBrand: 'visa',
      cardLast4: '2246',
    });
    expect(activityLabel(row, 'en')).toBe('Booking refund');
    expect(row.icon).toBe('refund');
  });
  it.each([
    'WithdrawRequest',
    'WithdrawComplete',
    'WithdrawCancelled',
    'WithdrawRejected',
    'WithdrawReturned',
    'WithdrawFee',
  ])('%s links straight to the customer status page or admin detail', type => {
    const movement = { ...tx(type), sourceKind: 'Withdrawal', sourceId: 'withdrawal/one' };
    expect(activityRow(movement).href).toBe('/withdrawals/withdrawal%2Fone?view=customer');
    expect(activityRow(movement, true).href).toBe('/withdrawals/withdrawal%2Fone');
  });
  it.each(['BookingRequest', 'BookingComplete', 'BookingRefund', 'BookingCancel', 'PriorityFee'])(
    '%s links to the booking',
    type => {
      expect(activityRow({ ...tx(type), sourceKind: 'Booking', sourceId: 'booking/one' }).href).toBe(
        '/bookings/booking%2Fone',
      );
    },
  );
  it('keeps the transaction link when the source is missing or incompatible', () => {
    for (const source of [{ sourceKind: 'Withdrawal' }, { sourceKind: 'Booking', sourceId: 'wrong-kind' }])
      expect(activityRow({ ...tx('WithdrawRequest'), ...source }).href).toBe('/transactions/transaction%2Fone');
  });
  it.each([
    ['BookingRequest', false, 'train'],
    ['BookingComplete', false, 'ticket'],
    ['BookingRefund', true, 'refund'],
    ['WithdrawRequest', false, 'withdrawal'],
    ['WithdrawFee', false, 'fee'],
    ['DepositFee', false, 'fee'],
    ['PriorityFee', false, 'fee'],
    ['PriorityFee', true, 'refund'],
    ['FutureMovement', false, 'unknown'],
  ])('%s has its own movement icon', (type, incoming, icon) => {
    expect(activityRow(tx(type as string, incoming as boolean)).icon).toBe(icon);
  });
});
