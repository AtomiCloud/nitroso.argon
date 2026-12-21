import type { TransactionPrincipalRes } from '$lib/api/core/data-contracts';

const movement = (transactionType: string, from: string, to: string, amount: number): TransactionPrincipalRes => ({
  id: transactionType,
  name: `Ledger name: ${transactionType}`,
  createdAt: '2026-12-20T02:30:00Z',
  transactionType,
  amount,
  from,
  to,
});

/** Real ledger account paths: settlement spends reserves, not the usable Balance a second time. */
export const walletLifecycles = [
  {
    name: 'withdrawal hold → settle',
    rows: [
      movement('WithdrawRequest', 'Usable Wallet', 'Withdraw Reserve', 30),
      movement('WithdrawComplete', 'Withdraw Reserve', 'Bunny Booker', 29.85),
      movement('WithdrawFee', 'Withdraw Reserve', 'BunnyBooker Withdrawal Fee', 0.15),
    ],
    amounts: ['-S$30.00', 'S$29.85', 'S$0.15'],
    effects: ['out', 'info', 'info'],
  },
  {
    name: 'withdrawal hold → cancel',
    rows: [
      movement('WithdrawRequest', 'Usable Wallet', 'Withdraw Reserve', 30),
      movement('WithdrawCancelled', 'Withdraw Reserve', 'Usable Wallet', 30),
    ],
    amounts: ['-S$30.00', '+S$30.00'],
    effects: ['out', 'in'],
  },
  {
    name: 'booking hold → complete',
    rows: [
      movement('BookingRequest', 'Usable Wallet', 'Booking Reserve', 3.5),
      movement('BookingComplete', 'Booking Reserve', 'Bunny Booker', 3.5),
    ],
    amounts: ['-S$3.50', 'S$3.50'],
    effects: ['out', 'info'],
  },
  {
    name: 'booking hold → cancel',
    rows: [
      movement('BookingRequest', 'Usable Wallet', 'Booking Reserve', 3.5),
      movement('BookingCancel', 'Booking Reserve', 'Usable Wallet', 3.5),
    ],
    amounts: ['-S$3.50', '+S$3.50'],
    effects: ['out', 'in'],
  },
];
