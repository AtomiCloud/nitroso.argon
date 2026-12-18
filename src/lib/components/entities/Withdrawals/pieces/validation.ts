import { validatePayeeName, normalizePayeeName, type PayeeNameError } from '../payout';

/** Input like "20", "20.5", "20.50". No sign, no exponent, at most 2 decimals. */
const AMOUNT_RE = /^\d+(\.\d{1,2})?$/;

export type AmountError = 'required' | 'invalid' | 'tooManyDecimals' | 'notPositive';

/** `error` is null when the text is a valid amount (then `amount`/`cents` are set). */
export interface ParsedAmount {
  error: AmountError | null;
  amount: number;
  cents: number;
}

const bad = (error: AmountError): ParsedAmount => ({ error, amount: 0, cents: 0 });

/** Parse what the user typed into an SGD amount with at most 2 decimals. Display validation only. */
export function parseAmountInput(text: string | null | undefined): ParsedAmount {
  const t = (text ?? '').trim();
  if (t === '') return bad('required');
  if (/^\d+\.\d{3,}$/.test(t)) return bad('tooManyDecimals');
  if (!AMOUNT_RE.test(t)) return bad('invalid');
  const [whole, frac = ''] = t.split('.');
  const cents = Number(whole) * 100 + Number(frac.padEnd(2, '0'));
  if (!Number.isSafeInteger(cents)) return bad('invalid');
  if (cents <= 0) return bad('notPositive');
  return { error: null, amount: cents / 100, cents };
}

/** An API amount (already 2dp) as integer cents. */
export const toCents = (amount: number): number => Math.round(amount * 100);

/** Integer cents as the 2dp decimal text shown in an input. */
export const centsToText = (cents: number): string => (cents / 100).toFixed(2);

const SG_MOBILE_RE = /^[89]\d{7}$/;

/**
 * Singapore mobile numbers as the contract accepts them: `+6591234567`,
 * `91234567`, `+65 9123 4567`, `+65-91234567`. Returns the canonical
 * `+65-91234567` (the only form Airwallex takes) or null. The server is
 * authoritative; this only gives instant feedback.
 */
export function normalizeSgMobile(input: string | null | undefined): string | null {
  let t = (input ?? '').trim();
  if (t === '') return null;
  if (t.startsWith('+65')) t = t.slice(3);
  else if (t.startsWith('+')) return null;
  if (!/^[\d\s-]*$/.test(t)) return null;
  // a country-code separator may only be a single space or dash right after +65
  const digits = t.replace(/[\s-]/g, '');
  if (!SG_MOBILE_RE.test(digits)) return null;
  return `+65-${digits}`;
}

export type PayNowDetailsErrors = { name: PayeeNameError | null; phone: 'required' | 'invalid' | null };

export interface PayNowDetailsCheck {
  ok: boolean;
  errors: PayNowDetailsErrors;
  /** normalised values to send; null while invalid */
  value: { payNowFullName: string; payNowPhone: string } | null;
}

export function checkPayNowDetails(
  name: string | null | undefined,
  phone: string | null | undefined,
): PayNowDetailsCheck {
  const nameError = validatePayeeName(name);
  const normalizedPhone = normalizeSgMobile(phone);
  const phoneError: PayNowDetailsErrors['phone'] =
    (phone ?? '').trim() === '' ? 'required' : normalizedPhone ? null : 'invalid';
  const ok = nameError == null && phoneError == null && normalizedPhone != null;
  return {
    ok,
    errors: { name: nameError, phone: phoneError },
    value: ok ? { payNowFullName: normalizePayeeName(name ?? ''), payNowPhone: normalizedPhone as string } : null,
  };
}
