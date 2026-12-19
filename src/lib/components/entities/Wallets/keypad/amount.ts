/**
 * Shared amount entry for the wallet bottom sheets (Top up, Withdraw).
 *
 * The typed amount is kept as the raw text the person entered ("12.5", "0.", "")
 * so the display can show exactly what was typed (a trailing "." or "0" stays
 * visible). Every helper here is pure so the keypad rules are unit-tested
 * without a browser.
 */
import { toCents } from '$lib/components/entities/Withdrawals/pieces/validation';
import { formatNumber } from '$lib/i18n/format';
import type { SupportedLocale } from '$lib/i18n/resolve';

/** A key on the on-screen keypad. */
export type KeypadKey = '0' | '1' | '2' | '3' | '4' | '5' | '6' | '7' | '8' | '9' | '.' | 'backspace';

/** Money has two decimals: a third one is ignored. */
export const MAX_DECIMALS = 2;
/** Whole-dollar digits we accept (S$999,999): keeps the display on one line. */
export const MAX_WHOLE_DIGITS = 6;

/** Keypad layout, row by row (3 per row). */
export const KEYPAD_LAYOUT: readonly KeypadKey[] = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '.', '0', 'backspace'];

/** Top up: zinc's PaymentValidator minimum. */
export const TOPUP_MIN = 5;
/** Top up: one place for the upper limit (placeholder until the owner sets the real one). */
export const TOPUP_MAX = 2000;
/** Top up quick amounts (set, never add). */
export const TOPUP_CHIPS: readonly number[] = [10, 20, 50, 100];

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

/**
 * "S$12.50" in every locale. `formatMoney` gives "$12.50" for en-SG, which is
 * ambiguous next to the sheets' "S$" display, so the wallet sheets use this.
 * `whole` drops the decimals for round chip amounts ("S$20").
 */
export function formatSgd(amount: number, locale: SupportedLocale, opts: { whole?: boolean } = {}): string {
  const digits = opts.whole ? 0 : 2;
  const n = formatNumber(Math.abs(amount), locale, { minimumFractionDigits: digits, maximumFractionDigits: digits });
  return `${amount < 0 ? '-' : ''}S$${n}`;
}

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
