import type { Api } from '$lib/api/core/Api';
import type { TransactionPrincipalRes } from '$lib/api/core/data-contracts';
import { formatMoney, formatStandalone } from '$lib/i18n';
import type { SupportedLocale } from '$lib/i18n/resolve';
import { cardBrand } from '../Withdrawals/pieces/badges';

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
export function activityRow(transaction: TransactionPrincipalRes, admin = false) {
  const incoming = transaction.to === 'Usable Wallet';
  const label =
    transaction.transactionType === 'BookingTerminated' && transaction.amount === 0
      ? 'bookingEnded'
      : transaction.transactionType === 'PriorityFee' && incoming
        ? 'feeRefunded'
        : (labels[transaction.transactionType ?? ''] ?? 'movement');
  const paymentMethod =
    transaction.sourceKind === 'Payment' && ['Deposit', 'DepositFee'].includes(transaction.transactionType ?? '')
      ? transaction.paymentMethod
      : null;
  return {
    id: transaction.id,
    createdAt: transaction.createdAt,
    labelKey: `wallets.activity.${label}`,
    amount: Math.abs(transaction.amount),
    incoming,
    amountClass: incoming ? 'text-emerald-700 dark:text-emerald-400' : 'text-foreground',
    href: activityHref(transaction, admin),
    paymentMethod,
    cardBrand: transaction.cardBrand,
    cardLast4: transaction.cardLast4,
    icon: activityIcon(transaction.transactionType, paymentMethod, label),
  };
}

/** Detail routes choose their own authorized view; customer wallet links request its status timeline. */
export function activityHref(tx: TransactionPrincipalRes, admin = false): string {
  const source = tx.sourceId ? encodeURIComponent(tx.sourceId) : null;
  if (source && tx.sourceKind === 'Withdrawal' && tx.transactionType?.startsWith('Withdraw'))
    return `/withdrawals/${source}${admin ? '' : '?view=customer'}`;
  if (
    source &&
    tx.sourceKind === 'Booking' &&
    (tx.transactionType?.startsWith('Booking') || tx.transactionType === 'PriorityFee')
  )
    return `/bookings/${source}`;
  return `/transactions/${encodeURIComponent(tx.id)}`;
}

export type ActivityIcon =
  | 'fee'
  | 'refund'
  | 'withdrawal'
  | 'train'
  | 'ticket'
  | 'card'
  | 'wallet'
  | 'paynow'
  | 'topup'
  | 'unknown';

function activityIcon(type: string | null | undefined, method: string | null | undefined, label: string): ActivityIcon {
  if (['WithdrawFee', 'DepositFee'].includes(type ?? '') || label === 'priorityFee') return 'fee';
  if (['bookingRefunded', 'bookingCancelled', 'feeRefunded'].includes(label)) return 'refund';
  if (type && labels[type] && type.startsWith('Withdraw')) return 'withdrawal';
  if (type === 'BookingRequest') return 'train';
  if (type && labels[type] && type.startsWith('Booking')) return 'ticket';
  if (type === 'Deposit') {
    if (method === 'card') return 'card';
    if (method === 'googlepay' || method === 'applepay') return 'wallet';
    if (method === 'pay_now') return 'paynow';
    return 'topup';
  }
  return 'unknown';
}

export type ActivityRow = ReturnType<typeof activityRow>;

/** Describe only stored payment facts; older zinc and unknown methods retain the generic movement label. */
export function activityLabel(row: ActivityRow, locale: SupportedLocale): string {
  const t = (key: string, values?: Record<string, string>) => formatStandalone(key, { locale, values });
  const label = t(row.labelKey);
  const method = row.paymentMethod;
  if (!['card', 'googlepay', 'applepay', 'pay_now'].includes(method ?? '')) return label;
  const brand = cardBrand({ brand: row.cardBrand ?? '', last4: row.cardLast4 ?? '' });
  const last4 = row.cardLast4?.trim();
  const card = last4
    ? t('wallets.activity.cardEnding', {
        brand: brand || t('wallets.activity.card'),
        last4,
      })
    : brand;
  let detail =
    method === 'pay_now'
      ? 'PayNow'
      : method === 'card'
        ? card || t('wallets.activity.card')
        : method === 'googlepay'
          ? 'Google Pay'
          : 'Apple Pay';
  if ((method === 'googlepay' || method === 'applepay') && card)
    detail = t('wallets.activity.walletCard', { wallet: detail, card });
  return `${label} · ${detail}`;
}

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
  admin = false,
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
    .map(tx => activityRow(tx, admin));
}
