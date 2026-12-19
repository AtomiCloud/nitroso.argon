import { formatNumber } from '$lib/i18n/format';
import type { SupportedLocale } from '$lib/i18n/resolve';

/** The number part alone ("48.00"), for the big amount whose "S$" is drawn smaller beside it. */
export function sgdNumber(amount: number, locale: SupportedLocale): string {
  return formatNumber(Math.abs(amount), locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}
