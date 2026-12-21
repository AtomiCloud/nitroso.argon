/**
 * The minimum withdrawal (zinc #107): `Withdrawal:MinWithdrawalAmount`, default 1.00, enforced on every create
 * path (legacy PayNow + CardRefund, single-source quote/create, picks total). zinc does NOT expose it through
 * the API on older versions, so argon falls back to zinc's default here; since zinc #115 the settings and sources
 * responses carry `minWithdrawalAmount` and `resolveMinimum` prefers it. It is only ever a hint and an instant check: zinc re-checks and its answer (`amount_below_minimum`) is authoritative, so
 * a changed server setting costs a clean server rejection, never a wrong payout.
 *
 * Owner decision (zinc #107): an amount equal to the WHOLE remaining balance is allowed even below the
 * minimum, so a small leftover is never stranded. "Whole" = the source's full withdrawable amount
 * (single source), everything withdrawable (picks), the wallet's usable balance (legacy PayNow) or the whole
 * refundable pool (legacy card refund).
 */
export const MIN_WITHDRAWAL_AMOUNT = 1;

/** The server's minimum when it sent a sane one (finite, > 0), else the 1.00 default. */
export function resolveMinimum(fromApi: number | null | undefined): number {
  return typeof fromApi === 'number' && Number.isFinite(fromApi) && fromApi > 0 ? fromApi : MIN_WITHDRAWAL_AMOUNT;
}

const cents = (n: number): number => Math.round(n * 100);

/**
 * Is `amount` below the minimum and NOT the whole remaining balance? `whole` is the balance the amount would
 * have to equal to be allowed under the minimum (null when unknown: then nothing is exempted, the server decides).
 */
export function belowMinimum(
  amount: number,
  whole: number | null | undefined,
  minimum: number = MIN_WITHDRAWAL_AMOUNT,
): boolean {
  if (!Number.isFinite(amount) || amount <= 0) return false;
  if (cents(amount) >= cents(minimum)) return false;
  return !(whole != null && Number.isFinite(whole) && cents(amount) === cents(whole));
}
