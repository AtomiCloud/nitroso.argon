/**
 * Months whose gathered GROSS DEPOSITS are known to be low, and by how much.
 *
 * 137 card top-ups were paid at Airwallex and credited to wallets. An
 * out-of-order webhook then wrote each payment's stored state backwards:
 * Status to REQUIRES_* and CapturedAmount to 0. zinc's invoice gather counts
 * only Status = 'SUCCEEDED' payments and sums CapturedAmount, so for these
 * months the figure shown under "Gross deposits" misses that money. The owner
 * chose to leave the rows as they are (!A344, 22 Dec 2026) and not run the
 * repair, so the page says so instead of letting the figure pass as complete.
 *
 * The story, the per-month table and the read-only SQL that reproduces it
 * live in zinc. Change them there first:
 *   - docs/partner-invoice-known-gaps.md
 *   - the KNOWN GAP comment above the Status = 'SUCCEEDED' filter in
 *     App/Modules/Invoices/Data/InvoiceInputRepository.cs
 *
 * NOT affected, so never extend this to them: KTMB top-ups (inputs.topups,
 * the RM/SGD funded totals and the FX rate) and the payment fees. Both are
 * read from other tables.
 *
 * This is a frozen record, not a calculation. When the rows are repaired,
 * delete the month here; the zinc doc says what else to update.
 */
export interface RegressedTopupGap {
  /** What the gathered gross deposits miss, in SGD. */
  readonly sgd: number;
  /** How many card top-ups that money came from. */
  readonly topups: number;
  /**
   * How much too high (relative) the processing-fee rate is: the missing
   * amount divided by the gathered gross deposits, because the engine divides
   * the month's payment fees by gross deposits. Measured 22 Dec 2026; 2026-12
   * was still open that day. Null where it was not measured.
   */
  readonly feeRateHighPct: number | null;
}

/** Keyed the way monthParam() spells a month: "MM-yyyy", Singapore calendar. */
export const REGRESSED_TOPUP_GAPS: Readonly<Record<string, RegressedTopupGap>> = {
  '06-2026': { sgd: 80, topups: 2, feeRateHighPct: 0.15 },
  '07-2026': { sgd: 215, topups: 11, feeRateHighPct: 0.27 },
  '08-2026': { sgd: 130, topups: 8, feeRateHighPct: 0.19 },
  '09-2026': { sgd: 148, topups: 8, feeRateHighPct: 0.22 },
  '10-2026': { sgd: 738, topups: 27, feeRateHighPct: 1.09 },
  '11-2026': { sgd: 1116, topups: 49, feeRateHighPct: 1.51 },
  // 2026-12: the missing amount is final (#83 stopped new regressions on 17 Dec), but the month was still open
  // when the rate was measured, so a percentage would read high once the month closes: none shown.
  '12-2026': { sgd: 762, topups: 30, feeRateHighPct: null },
  '06-2024': { sgd: 24, topups: 1, feeRateHighPct: null },
  '11-2025': { sgd: 10, topups: 1, feeRateHighPct: null },
};

/** The gap for one month ("MM-yyyy"), or null when its gathered deposits are complete. */
export function regressedTopupGap(month: string): RegressedTopupGap | null {
  // hasOwn, not a plain lookup: "constructor" and the like are not months.
  return Object.hasOwn(REGRESSED_TOPUP_GAPS, month) ? REGRESSED_TOPUP_GAPS[month] : null;
}
