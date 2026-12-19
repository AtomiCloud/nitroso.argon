import { formatNumber } from '$lib/i18n/format';
import type { SupportedLocale } from '$lib/i18n/resolve';

/**
 * Money as the wallet design shows it: "S$12.50" ("$" alone is ambiguous next to "S$"). Same signature and result
 * as `formatSgd` in the wallet keypad's amount.ts (PR #419); once that merges this file can re-export it.
 */
export function formatSgd(amount: number, locale: SupportedLocale, opts: { whole?: boolean } = {}): string {
  const digits = opts.whole ? 0 : 2;
  const n = formatNumber(Math.abs(amount), locale, { minimumFractionDigits: digits, maximumFractionDigits: digits });
  return `${amount < 0 ? '-' : ''}S$${n}`;
}

/** The number part alone ("48.00"), for the big amount whose "S$" is drawn smaller beside it. */
export function sgdNumber(amount: number, locale: SupportedLocale): string {
  return formatNumber(Math.abs(amount), locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}
