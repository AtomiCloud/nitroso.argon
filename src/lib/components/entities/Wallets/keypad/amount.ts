/**
 * Shared amount entry for the wallet bottom sheets (Top up, Withdraw).
 *
 * The typed amount is kept as the raw text the person entered ("12.5", "0.", "")
 * so the display can show exactly what was typed (a trailing "." or "0" stays
 * visible). Every helper here is pure so the keypad rules are unit-tested
 * without a browser.
 */
import { toCents } from '$lib/components/entities/Withdrawals/pieces/validation';
import { formatNumber, formatSgd } from '$lib/i18n/format';
import type { SupportedLocale } from '$lib/i18n/resolve';

/** A key on the on-screen keypad. */
export type KeypadKey = '0' | '1' | '2' | '3' | '4' | '5' | '6' | '7' | '8' | '9' | '.' | 'backspace';

/** Money has two decimals: a third one is ignored. */
export const MAX_DECIMALS = 2;
/** Whole-dollar digits we accept (S$999,999): keeps the display on one line. */
export const MAX_WHOLE_DIGITS = 6;

/** Keypad layout, row by row (3 per row). */
export const KEYPAD_LAYOUT: readonly KeypadKey[] = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '.', '0', 'backspace'];

/**
 * Top up: zinc's default minimum (Payment:MinDepositAmount, 5.00). zinc sends the minimum in effect on
 * GET Payment/limits (staging lowers it so live tests cost cents); this is only the fallback for an older
 * zinc or a failed read. zinc re-checks every top-up, so a stale hint costs a clean rejection, never money.
 */
export const TOPUP_MIN = 5;
/** Top up: the upper limit. zinc stores top-up amounts as numeric(5,2) (PaymentValidator PrecisionScale(5, 2)), so S$999.99 is the most it accepts. */
export const TOPUP_MAX = 999.99;
/** Top up quick amounts (set, never add). */
export const TOPUP_CHIPS: readonly number[] = [10, 20, 50, 100];
/** Top up quick amounts when the server minimum is below S$5 (staging: cheap live tests). */
export const TOPUP_CHIPS_SMALL: readonly number[] = [1, 2, 5, 10];

/** The server's top-up minimum when it sent a sane one (finite, > 0, whole cents), else the S$5 default. */
export function resolveTopUpMin(fromApi: number | null | undefined): number {
  return typeof fromApi === 'number' && Number.isFinite(fromApi) && fromApi > 0 ? toCents(fromApi) / 100 : TOPUP_MIN;
}

/**
 * The quick amounts for a minimum: the usual 10/20/50/100 at the S$5 default or above (production),
 * 1/2/5/10 below it (staging), never a chip under the minimum.
 */
export function topUpChips(min: number): readonly number[] {
  const set = min < TOPUP_MIN ? TOPUP_CHIPS_SMALL : TOPUP_CHIPS;
  return set.filter(c => toCents(c) >= toCents(min));
}

/**
 * Apply one key to the typed text. Invalid presses return the text unchanged:
 * a second ".", a third decimal, a 7th whole digit, or "backspace" on "".
 */
export function pressKey(text: string, key: KeypadKey): string {
  const t = text ?? '';
  if (key === 'backspace') return t.slice(0, -1);
  const dot = t.indexOf('.');
  if (key === '.') {
    if (dot >= 0) return t;
    return t === '' ? '0.' : `${t}.`;
  }
  if (!/^\d$/.test(key)) return t;
  if (dot >= 0) {
    if (t.length - dot - 1 >= MAX_DECIMALS) return t;
    return t + key;
  }
  // no leading zeros: "0" then "5" is "5", "0" then "0" stays "0"
  if (t === '0') return key;
  if (t.length >= MAX_WHOLE_DIGITS) return t;
  return t + key;
}

/** Map a physical keyboard key to a keypad key; null when the key is not ours. */
export function keyFromKeyboard(key: string): KeypadKey | null {
  if (/^\d$/.test(key)) return key as KeypadKey;
  if (key === '.' || key === 'Decimal') return '.';
  if (key === 'Backspace') return 'backspace';
  return null;
}

/** The typed text as integer cents; null while nothing (or only "0." / ".") has been typed. */
export function textToCents(text: string): number | null {
  const t = (text ?? '').trim();
  if (t === '' || !/^\d*\.?\d*$/.test(t) || !/\d/.test(t)) return null;
  const n = Number(t.endsWith('.') ? t.slice(0, -1) : t);
  if (!Number.isFinite(n)) return null;
  return toCents(n);
}

/** Integer cents as the text a chip puts in the display ("20", "12.34"). */
export function centsToTyped(cents: number): string {
  if (cents % 100 === 0) return String(cents / 100);
  return (cents / 100).toFixed(2);
}

export type AmountCheck = 'empty' | 'zero' | 'below_min' | 'above_max' | 'ok';

/**
 * Check an amount in cents against the sheet's limits.
 * `whole` (cents) is the whole remaining balance: it is allowed even below `min`
 * (owner rule: a small leftover is never stranded). `max` is inclusive.
 */
export function checkAmount(
  cents: number | null,
  limits: { min: number; max?: number | null; whole?: number | null },
): AmountCheck {
  if (cents == null) return 'empty';
  if (cents <= 0) return 'zero';
  if (limits.max != null && cents > toCents(limits.max)) return 'above_max';
  if (cents < toCents(limits.min) && !(limits.whole != null && cents === limits.whole)) return 'below_min';
  return 'ok';
}

/** "S$12.50" in every locale: the one SGD formatter lives in `$lib/i18n/format`. */
export { formatSgd };

/** Is this chip the current amount? (compares cents, so "20" and "20.00" match) */
export function chipSelected(text: string, chipCents: number): boolean {
  return textToCents(text) === chipCents;
}

/**
 * The typed text for the big display, with locale grouping on the whole part
 * and the decimals exactly as typed ("1234.5" → "1,234.5", "0." → "0.").
 * An empty entry shows "0" (rendered greyed out by the caller).
 */
export function displayTyped(text: string, locale: SupportedLocale): string {
  const t = text ?? '';
  if (t === '') return '0';
  const [whole, dec] = t.split('.');
  // the locale's decimal sign: format 1.5 and take what sits between the digits
  const sep = formatNumber(1.5, locale, { minimumFractionDigits: 1 }).replace(/\d/g, '') || '.';
  const w = formatNumber(Number(whole === '' ? '0' : whole), locale, { maximumFractionDigits: 0 });
  return dec === undefined ? w : `${w}${sep}${dec}`;
}
