import type { Api } from '$lib/api/core/Api';
import type { TransactionPrincipalRes } from '$lib/api/core/data-contracts';
import { formatMoney } from '$lib/i18n';
import type { SupportedLocale } from '$lib/i18n/resolve';

export const RECENT_ACTIVITY_LIMIT = 8;

const labels: Record<string, string> = {
  Deposit: 'topUp',
  BookingRequest: 'bookingHeld',
  BookingComplete: 'ticketBought',
  BookingCancel: 'bookingCancelled',
  BookingRefund: 'bookingRefunded',
  BookingDuplicate: 'bookingRefunded',
  BookingTerminated: 'bookingRefunded',
  WithdrawRequest: 'withdrawalRequested',
  WithdrawComplete: 'withdrawalCompleted',
  WithdrawCancelled: 'withdrawalCancelled',
  WithdrawRejected: 'withdrawalRejected',
  WithdrawReturned: 'withdrawalReturned',
  WithdrawFee: 'withdrawalFee',
  DepositFee: 'topUpFee',
  PriorityFee: 'priorityFee',
  Promotional: 'promotionalCredit',
  Transfer: 'transfer',
};

/** Ledger amounts are unsigned. Accounts, including reserves, determine direction. */
export function activityRow(transaction: TransactionPrincipalRes) {
  const incoming = transaction.to === 'Usable Wallet';
  const label =
    transaction.transactionType === 'BookingTerminated' && transaction.amount === 0
      ? 'bookingEnded'
      : transaction.transactionType === 'PriorityFee' && incoming
        ? 'feeRefunded'
        : (labels[transaction.transactionType ?? ''] ?? 'movement');
  return {
    id: transaction.id,
    createdAt: transaction.createdAt,
    labelKey: `wallets.activity.${label}`,
    amount: Math.abs(transaction.amount),
    incoming,
    amountClass: incoming ? 'text-emerald-700 dark:text-emerald-400' : 'text-foreground',
    href: `/transactions/${encodeURIComponent(transaction.id)}`,
  };
}

export type ActivityRow = ReturnType<typeof activityRow>;

export function activityAmount(row: ActivityRow, locale: SupportedLocale): string {
  return `${row.amount === 0 ? '' : row.incoming ? '+' : '-'}${formatMoney(row.amount, locale)}`;
}

export function transactionsHref(userId: string): string {
  return `/transactions?userId=${encodeURIComponent(userId)}`;
}

/** Explicit owner AND wallet filters; never fall back to an unscoped list. */
export async function loadRecentActivity(
  api: Pick<Api, 'vTransactionDetail'>,
  userId: string,
  walletId: string,
  signal?: AbortSignal,
): Promise<ActivityRow[]> {
  if (!userId || !walletId) throw new Error('Wallet scope required');
  const response = await api.vTransactionDetail(
    '1',
    {
      userId,
      WalletId: walletId,
      Limit: RECENT_ACTIVITY_LIMIT,
      Skip: 0,
    },
    { signal },
  );
  if (!response.ok) throw new Error('Recent activity unavailable');
  return response.data
    .slice()
    .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
    .slice(0, RECENT_ACTIVITY_LIMIT)
    .map(activityRow);
}
