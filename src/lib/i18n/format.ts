/**
 * Locale-aware formatting helpers (FR12).
 *
 * SSR-safe by construction: every function takes the active locale explicitly
 * (pass `$lang` from `$lib/i18n`) and uses the stateless `Intl` APIs. They never
 * read svelte-i18n's process-global `$locale`, so a server render is always
 * driven by the request-scoped locale and can never bleed across requests.
 *
 * Use these for the FR12 values — booking dates/times, costs/prices, wallet
 * balances, and transaction amounts/dates — instead of ad-hoc
 * `toLocaleString()`/`toFixed()` calls.
 */
import type { SupportedLocale } from './resolve';
import { SINGAPORE_ZONE, eventZoneLabel } from '$lib/time/viewer-zone';

/** The helper's semantic name chooses the zone; callers may only choose the display style. */
type ZonedDateOptions = Omit<Intl.DateTimeFormatOptions, 'timeZone' | 'timeZoneName'>;

/**
 * Map an app locale to the richest BCP-47 tag we want `Intl` to use. We pin a
 * region so currency/number grouping and date order are stable and unambiguous:
 *   - `en` → `en-SG` (the app's home market)
 *   - `zh` → `zh-SG` (Simplified, Singapore conventions)
 *   - `ms` → `ms-MY`
 */
const INTL_LOCALE: Record<SupportedLocale, string> = {
  en: 'en-SG',
  zh: 'zh-SG',
  ms: 'ms-MY',
};

function tag(locale: SupportedLocale): string {
  return INTL_LOCALE[locale] ?? INTL_LOCALE.en;
}

function toDate(value: Date | string | number): Date {
  return value instanceof Date ? value : new Date(value);
}

/**
 * Format an SGD amount as "S$12.30" in every locale (negative: "-S$1.15").
 *
 * `Intl` renders SGD as a bare "$" for en/zh ("$12.30") and as "SGD 12.30" for
 * ms, which is ambiguous in an app that also shows MYR (KTMB costs). Every SGD
 * amount in the app uses this one shape. `formatMoney` ignores extra Intl options for SGD (always 2 dp). `whole` drops the decimals for round
 * chip amounts ("S$20").
 */
export function formatSgd(amount: number, locale: SupportedLocale, opts: { whole?: boolean } = {}): string {
  const digits = opts.whole ? 0 : 2;
  const n = formatNumber(Math.abs(amount), locale, { minimumFractionDigits: digits, maximumFractionDigits: digits });
  return `${amount < 0 ? '-' : ''}S$${n}`;
}

/**
 * Format a monetary amount in locale-appropriate form (FR12).
 * Defaults to SGD, the app's settlement currency, which always renders as
 * "S$12.30" (see `formatSgd`). Any other currency (e.g. the MYR KTMB costs)
 * keeps its own `Intl` rendering ("RM"/"MYR") and is never shown as S$.
 */
export function formatMoney(
  amount: number,
  locale: SupportedLocale,
  options: { currency?: string } & Intl.NumberFormatOptions = {},
): string {
  const { currency = 'SGD', ...rest } = options;
  if (currency.toUpperCase() === 'SGD') return formatSgd(amount, locale);
  return new Intl.NumberFormat(tag(locale), { style: 'currency', currency, ...rest }).format(amount);
}

/** Format a plain number with locale-appropriate grouping/decimals. */
export function formatNumber(value: number, locale: SupportedLocale, options: Intl.NumberFormatOptions = {}): string {
  return new Intl.NumberFormat(tag(locale), options).format(value);
}

/** Event instant as a date in the viewer zone. Null is only a hidden first-visit placeholder. */
export function formatEventDate(
  value: Date | string | number,
  locale: SupportedLocale,
  zone: string | null,
  options: ZonedDateOptions = {},
): string {
  return new Intl.DateTimeFormat(tag(locale), {
    dateStyle: 'medium',
    ...options,
    timeZone: zone ?? SINGAPORE_ZONE,
  }).format(toDate(value));
}

/**
 * Format two event dates as one compact range in the viewer zone ("17–19 Dec", "28 Nov – 2 Dec"); the same day collapses to one
 * date. zh joins two full dates ("12月17日–12月19日"): its native range form ("12-17至12-19") reads as numbers.
 */
export function formatEventDateRange(
  from: Date | string | number,
  to: Date | string | number,
  locale: SupportedLocale,
  zone: string | null,
  options: ZonedDateOptions = { day: 'numeric', month: 'short' },
): string {
  const f = new Intl.DateTimeFormat(tag(locale), { ...options, timeZone: zone ?? SINGAPORE_ZONE });
  const a = toDate(from);
  const b = toDate(to);
  if (f.format(a) === f.format(b)) return f.format(a);
  return locale === 'zh' ? `${f.format(a)}–${f.format(b)}` : f.formatRange(a, b);
}

/** Event instant in the viewer zone, with a zone label when its offset differs from Singapore. */
export function formatEventDateTime(
  value: Date | string | number,
  locale: SupportedLocale,
  zone: string | null,
  options: ZonedDateOptions = {},
): string {
  const date = toDate(value);
  const label = zone ? eventZoneLabel(date, zone) : '';
  const text = new Intl.DateTimeFormat(tag(locale), {
    dateStyle: 'medium',
    timeStyle: 'short',
    ...options,
    timeZone: zone ?? SINGAPORE_ZONE,
  }).format(date);
  return label ? `${text} ${label}` : text;
}

/** Event clock time in the viewer zone, with a zone label when needed. */
export function formatEventTime(
  value: Date | string | number,
  locale: SupportedLocale,
  zone: string | null,
  options: ZonedDateOptions = {},
): string {
  const date = toDate(value);
  const label = zone ? eventZoneLabel(date, zone) : '';
  const text = new Intl.DateTimeFormat(tag(locale), {
    timeStyle: 'short',
    ...options,
    timeZone: zone ?? SINGAPORE_ZONE,
  }).format(date);
  return label ? `${text} ${label}` : text;
}

/**
 * Format a "floating" clock time — a wall-clock label with no date and no
 * timezone, such as a booking/schedule slot ("13:00:00" always means 1pm,
 * wherever the page renders). The clock components are anchored to UTC and
 * formatted in UTC so the label survives ANY runtime timezone.
 *
 * Do NOT use `formatEventTime` for these: that formats an absolute instant in
 * the viewer zone, which would shift a train's wall-clock departure label.
 * `formatEventTime` is correct only for real
 * instants (an ISO timestamp from the API). Accepts "HH:mm" or "HH:mm:ss".
 */
export function formatClockTime(
  time: string | null | undefined,
  locale: SupportedLocale,
  options: Intl.DateTimeFormatOptions = {},
): string {
  const [h, m, s] = (time ?? '').split(':');
  const date = new Date(Date.UTC(1970, 0, 1, Number(h) || 0, Number(m) || 0, Number(s) || 0));
  return new Intl.DateTimeFormat(tag(locale), { timeStyle: 'short', timeZone: 'UTC', ...options }).format(date);
}

/**
 * Format a "floating" calendar date — a calendar day with no time and no
 * timezone, such as a booking date or passport expiry. The local calendar day
 * is re-anchored to UTC midnight and formatted in UTC, so the rendered day
 * never shifts when the runtime zone differs from Asia/Singapore.
 *
 * Pass a `Date` that already represents the intended day at local midnight —
 * which is exactly what `date-fns parse(…, new Date())` and
 * `DateValue.toDate(getLocalTimeZone())` produce. Use `formatEventDate` /
 * `formatEventDateTime` instead for real instants (an ISO timestamp), which SHOULD
 * be presented in the viewer zone.
 */
export function formatCalendarDate(
  value: Date,
  locale: SupportedLocale,
  options: Intl.DateTimeFormatOptions = {},
): string {
  const utc = new Date(Date.UTC(value.getFullYear(), value.getMonth(), value.getDate()));
  const usesDateParts = ['weekday', 'era', 'year', 'month', 'day'].some(part => part in options);
  // Intl forbids mixing dateStyle with granular date fields. Stats uses a
  // compact day/month/two-digit-year label, so only supply the default style
  // when the caller has not selected explicit date parts.
  const { dateStyle, ...dateParts } = options;
  const resolved = usesDateParts
    ? { timeZone: 'UTC', ...dateParts }
    : { dateStyle: dateStyle ?? 'medium', timeZone: 'UTC', ...dateParts };
  return new Intl.DateTimeFormat(tag(locale), resolved).format(utc);
}

/** Singapore accounting/bucket day. Never use for an event timestamp. */
export function formatSingaporeBusinessDate(
  value: Date | string | number,
  locale: SupportedLocale,
  options: ZonedDateOptions = {},
): string {
  return formatEventDate(value, locale, SINGAPORE_ZONE, options);
}
/** Singapore business-day range; its boundaries must also be computed in Singapore. */
export function formatSingaporeBusinessDateRange(
  from: Date | string | number,
  to: Date | string | number,
  locale: SupportedLocale,
  options: ZonedDateOptions = { day: 'numeric', month: 'short' },
): string {
  return formatEventDateRange(from, to, locale, SINGAPORE_ZONE, options);
}

/**
 * An invoice effective date is a Singapore business-day boundary. Preserve the
 * day the admin entered; immediate changes can have a time, which must remain
 * visible with an explicit translated Singapore label.
 */
export function formatSingaporeBusinessEffectiveAt(
  value: Date | string | number,
  locale: SupportedLocale,
  singaporeLabel: string,
): string {
  const date = toDate(value);
  const clock = new Intl.DateTimeFormat('en-US', {
    timeZone: SINGAPORE_ZONE,
    hourCycle: 'h23',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).format(date);
  if (clock === '00:00:00' && date.getUTCMilliseconds() === 0) return formatSingaporeBusinessDate(date, locale);
  return `${formatEventDateTime(date, locale, SINGAPORE_ZONE)} ${singaporeLabel}`;
}
