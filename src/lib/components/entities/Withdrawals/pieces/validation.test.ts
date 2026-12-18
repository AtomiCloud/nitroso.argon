import { describe, expect, it } from 'vitest';
import { centsToText, checkPayNowDetails, normalizeSgMobile, parseAmountInput, toCents } from './validation';

describe('parseAmountInput', () => {
  it.each([
    ['20', 2000],
    ['20.5', 2050],
    ['20.50', 2050],
    ['0.01', 1],
    [' 7.00 ', 700],
  ])('accepts %s', (text, cents) => {
    const r = parseAmountInput(text);
    expect(r.error).toBeNull();
    expect(r.cents).toBe(cents);
    expect(r.amount).toBe(cents / 100);
  });
  it.each([
    ['', 'required'],
    ['   ', 'required'],
    ['abc', 'invalid'],
    ['-5', 'invalid'],
    ['1e3', 'invalid'],
    ['1,000', 'invalid'],
    ['12.345', 'tooManyDecimals'],
    ['0', 'notPositive'],
    ['0.00', 'notPositive'],
  ])('rejects %s as %s', (text, error) => {
    expect(parseAmountInput(text).error).toBe(error);
  });
  it('converts API amounts to cents and back without drift', () => {
    expect(toCents(1.15)).toBe(115);
    expect(toCents(24.85)).toBe(2485);
    expect(centsToText(2485)).toBe('24.85');
    expect(centsToText(3000)).toBe('30.00');
  });
});

describe('normalizeSgMobile', () => {
  it.each(['+6591234567', '91234567', '+65 9123 4567', '+65-91234567', '81234567', ' 9123 4567 '])(
    'accepts %s',
    input => {
      expect(normalizeSgMobile(input)).toBe(`+65-${input.replace(/[^\d]/g, '').replace(/^65(?=\d{8}$)/, '')}`);
    },
  );
  it.each([
    '',
    '61234567',
    '9123456',
    '912345678',
    '+60912345678',
    '+1 9123 4567',
    'abcdefgh',
    '+65-9123-4567x',
    '+659',
  ])('rejects %j', input => {
    expect(normalizeSgMobile(input)).toBeNull();
  });
  it('canonical form is +65-XXXXXXXX', () => {
    expect(normalizeSgMobile('+65 9123 4567')).toBe('+65-91234567');
  });
});

describe('checkPayNowDetails', () => {
  it('accepts a legal name and an SG mobile, and normalises both', () => {
    const r = checkPayNowDetails('  Tan   Ah Kow ', '9123 4567');
    expect(r.ok).toBe(true);
    expect(r.value).toEqual({ payNowFullName: 'Tan Ah Kow', payNowPhone: '+65-91234567' });
  });
  it('reports each field separately and yields no value', () => {
    const r = checkPayNowDetails('A', '12345678');
    expect(r.ok).toBe(false);
    expect(r.value).toBeNull();
    expect(r.errors.name).toBe('tooShort');
    expect(r.errors.phone).toBe('invalid');
    expect(checkPayNowDetails('', '').errors).toEqual({ name: 'required', phone: 'required' });
    expect(checkPayNowDetails('Tan 123', '91234567').errors.name).toBe('invalidChars');
  });
});
