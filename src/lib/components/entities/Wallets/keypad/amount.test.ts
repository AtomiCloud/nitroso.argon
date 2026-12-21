import { describe, expect, it } from 'vitest';
import {
  KEYPAD_LAYOUT,
  TOPUP_CHIPS,
  TOPUP_CHIPS_SMALL,
  TOPUP_MAX,
  TOPUP_MIN,
  centsToTyped,
  checkAmount,
  chipSelected,
  displayTyped,
  formatSgd,
  keyFromKeyboard,
  resolveTopUpMin,
  topUpChips,
  pressKey,
  textToCents,
  type KeypadKey,
} from './amount';

const type = (keys: string, start = ''): string =>
  [...keys].reduce((t, k) => pressKey(t, (k === '<' ? 'backspace' : k) as KeypadKey), start);

describe('pressKey', () => {
  it('types digits left to right', () => {
    expect(type('125')).toBe('125');
  });
  it('allows at most 2 decimals', () => {
    expect(type('12.345')).toBe('12.34');
    expect(type('0.999')).toBe('0.99');
  });
  it('ignores a second decimal point', () => {
    expect(type('1.2.3')).toBe('1.23');
  });
  it('"." first gives "0."', () => {
    expect(type('.5')).toBe('0.5');
  });
  it('drops leading zeros', () => {
    expect(type('0005')).toBe('5');
    expect(type('00')).toBe('0');
    expect(type('0.05')).toBe('0.05');
  });
  it('caps the whole part at 6 digits', () => {
    expect(type('12345678')).toBe('123456');
    expect(type('123456.78')).toBe('123456.78');
  });
  it('backspace removes the last character and is safe on empty', () => {
    expect(type('12.5<')).toBe('12.');
    expect(type('12.5<<')).toBe('12');
    expect(type('<<')).toBe('');
    expect(type('.<')).toBe('0');
  });
  it('the keypad has 12 keys: 1-9, ".", 0, backspace', () => {
    expect(KEYPAD_LAYOUT).toEqual(['1', '2', '3', '4', '5', '6', '7', '8', '9', '.', '0', 'backspace']);
  });
});

describe('keyFromKeyboard', () => {
  it.each([
    ['7', '7'],
    ['0', '0'],
    ['.', '.'],
    ['Decimal', '.'],
    ['Backspace', 'backspace'],
  ])('%s → %s', (key, want) => {
    expect(keyFromKeyboard(key)).toBe(want);
  });
  it.each(['a', 'Enter', 'Escape', '-', 'e', ',', 'Tab'])('%s is not a keypad key', key => {
    expect(keyFromKeyboard(key)).toBeNull();
  });
});

describe('textToCents', () => {
  it.each([
    ['', null],
    ['.', null],
    ['0.', 0],
    ['0', 0],
    ['20', 2000],
    ['20.', 2000],
    ['20.5', 2050],
    ['0.07', 7],
    ['1999.99', 199999],
  ])('%s → %s', (t, c) => {
    expect(textToCents(t)).toBe(c);
  });
});

describe('chips', () => {
  it('top up chips are S$10/20/50/100', () => {
    expect(TOPUP_CHIPS).toEqual([10, 20, 50, 100]);
  });
  it('a chip SETS the typed text (whole dollars without decimals)', () => {
    expect(centsToTyped(2000)).toBe('20');
    expect(centsToTyped(1234)).toBe('12.34');
    expect(centsToTyped(1230)).toBe('12.30');
  });
  it('a chip shows selected when the amount equals it', () => {
    expect(chipSelected('20', 2000)).toBe(true);
    expect(chipSelected('20.00', 2000)).toBe(true);
    expect(chipSelected('20.5', 2000)).toBe(false);
    expect(chipSelected('', 2000)).toBe(false);
  });
});

describe('checkAmount (top up limits)', () => {
  const topup = { min: TOPUP_MIN, max: TOPUP_MAX };
  it('min is S$5 (zinc PaymentValidator) and max S$999.99 (zinc numeric(5,2))', () => {
    expect(TOPUP_MIN).toBe(5);
    expect(TOPUP_MAX).toBe(999.99);
  });
  it.each([
    [null, 'empty'],
    [0, 'zero'],
    [499, 'below_min'],
    [500, 'ok'],
    [2000, 'ok'],
    [99999, 'ok'],
    [100000, 'above_max'],
  ])('%s cents → %s', (cents, want) => {
    expect(checkAmount(cents, topup)).toBe(want);
  });
  it('the whole remaining balance is allowed below the minimum (withdraw rule)', () => {
    expect(checkAmount(50, { min: 1, whole: 50 })).toBe('ok');
    expect(checkAmount(50, { min: 1, whole: 60 })).toBe('below_min');
    expect(checkAmount(50, { min: 1, whole: null })).toBe('below_min');
  });
});

describe('displayTyped', () => {
  it('shows "0" when nothing is typed', () => {
    expect(displayTyped('', 'en')).toBe('0');
  });
  it('groups the whole part and keeps the decimals exactly as typed', () => {
    expect(displayTyped('1234.5', 'en')).toBe('1,234.5');
    expect(displayTyped('20.', 'en')).toBe('20.');
    expect(displayTyped('0.05', 'zh')).toBe('0.05');
    expect(displayTyped('123456', 'ms')).toBe('123,456');
  });
});

describe('formatSgd', () => {
  it('always says S$, in every locale', () => {
    expect(formatSgd(20, 'en')).toBe('S$20.00');
    expect(formatSgd(2000, 'zh')).toBe('S$2,000.00');
    expect(formatSgd(9.6, 'ms')).toBe('S$9.60');
    expect(formatSgd(50, 'en', { whole: true })).toBe('S$50');
    expect(formatSgd(-1.5, 'en')).toBe('-S$1.50');
  });
});

describe('server top-up minimum (zinc Payment:MinDepositAmount)', () => {
  it.each([
    [1, 1],
    [1.5, 1.5],
    [5, 5],
    [null, 5],
    [undefined, 5],
    [0, 5],
    [-1, 5],
    [Number.NaN, 5],
    [Number.POSITIVE_INFINITY, 5],
  ])('resolveTopUpMin(%s) → %s', (fromApi, min) => {
    expect(resolveTopUpMin(fromApi as number | null | undefined)).toBe(min);
  });
  it('production (S$5 or more) keeps the usual chips', () => {
    expect(topUpChips(5)).toEqual([10, 20, 50, 100]);
    expect(topUpChips(TOPUP_MIN)).toEqual(TOPUP_CHIPS);
  });
  it('staging (under S$5) gets cheap chips', () => {
    expect(TOPUP_CHIPS_SMALL).toEqual([1, 2, 5, 10]);
    expect(topUpChips(1)).toEqual([1, 2, 5, 10]);
  });
  it('never offers a chip under the minimum', () => {
    expect(topUpChips(1.5)).toEqual([2, 5, 10]);
    expect(topUpChips(15)).toEqual([20, 50, 100]);
  });
  it('the S$1 minimum: 0.99 is refused, 1.00 is fine', () => {
    expect(checkAmount(99, { min: 1, max: TOPUP_MAX })).toBe('below_min');
    expect(checkAmount(100, { min: 1, max: TOPUP_MAX })).toBe('ok');
  });
});
