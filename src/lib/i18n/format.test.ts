import { describe, it, expect } from 'vitest';
import {
  formatMoney,
  formatSgd,
  formatNumber,
  formatEventDate,
  formatEventDateRange,
  formatEventDateTime,
  formatEventTime,
  formatClockTime,
  formatCalendarDate,
} from './format';

// A fixed instant: 2024-01-15T04:00:00Z == 2024-01-15 12:00 (noon) in Asia/Singapore.
// Noon SGT keeps the calendar date stable regardless of the formatter's day boundary.
const INSTANT = new Date('2024-01-15T04:00:00Z');

describe('formatMoney (FR12)', () => {
  it('formats SGD by default as S$ with locale-appropriate grouping, in every locale', () => {
    expect(formatMoney(1234.5, 'en')).toBe('S$1,234.50');
    expect(formatMoney(1234.5, 'zh')).toBe('S$1,234.50');
    expect(formatMoney(1234.5, 'ms')).toBe('S$1,234.50');
  });

  it('always shows two decimals and puts the minus before the S$', () => {
    expect(formatMoney(12.3, 'en')).toBe('S$12.30');
    expect(formatMoney(0, 'en')).toBe('S$0.00');
    expect(formatMoney(-1.15, 'en')).toBe('-S$1.15');
    expect(formatMoney(-1.15, 'ms')).toBe('-S$1.15');
  });

  it('treats an explicit SGD currency like the default', () => {
    expect(formatMoney(5, 'en', { currency: 'SGD' })).toBe('S$5.00');
    expect(formatMoney(5, 'ms', { currency: 'sgd' })).toBe('S$5.00');
  });

  it('leaves other currencies on their own Intl rendering (never S$)', () => {
    expect(formatMoney(10, 'en', { currency: 'USD' })).toContain('10.00');
    expect(formatMoney(10, 'en', { currency: 'USD' })).toBe('US$10.00');
    expect(formatMoney(1234.5, 'en', { currency: 'MYR' }).replace(/\s/g, ' ')).toBe('MYR 1,234.50');
    expect(formatMoney(1234.5, 'ms', { currency: 'MYR' }).replace(/\s/g, ' ')).toBe('RM 1,234.50');
  });
});

describe('formatSgd', () => {
  it('is the same shape as formatMoney for SGD', () => {
    expect(formatSgd(20, 'en')).toBe(formatMoney(20, 'en'));
    expect(formatSgd(50, 'en', { whole: true })).toBe('S$50');
  });
});

describe('formatNumber (FR12)', () => {
  it('applies locale grouping', () => {
    expect(formatNumber(1234567, 'en')).toBe('1,234,567');
  });
});

describe('formatEventDate (FR12)', () => {
  it('renders the same instant in distinct, locale-appropriate forms', () => {
    const en = formatEventDate(INSTANT, 'en', 'Asia/Singapore', { dateStyle: 'long' });
    const zh = formatEventDate(INSTANT, 'zh', 'Asia/Singapore', { dateStyle: 'long' });
    const ms = formatEventDate(INSTANT, 'ms', 'Asia/Singapore', { dateStyle: 'long' });

    expect(en).toBe('15 January 2024');
    expect(ms).toContain('Januari'); // Malay month name
    expect(zh).toContain('年'); // Chinese year marker

    // All three are genuinely different renderings.
    expect(new Set([en, zh, ms]).size).toBe(3);
  });

  it('accepts ISO strings and numbers, not just Date objects', () => {
    expect(formatEventDate('2024-01-15T04:00:00Z', 'en', 'Asia/Singapore', { dateStyle: 'long' })).toBe(
      '15 January 2024',
    );
    expect(formatEventDate(INSTANT.getTime(), 'en', 'Asia/Singapore', { dateStyle: 'long' })).toBe('15 January 2024');
  });
});

describe('formatEventDateTime / formatEventTime (FR12)', () => {
  it('renders date + time and differs across locales', () => {
    const en = formatEventDateTime(INSTANT, 'en', 'Asia/Singapore');
    const zh = formatEventDateTime(INSTANT, 'zh', 'Asia/Singapore');
    const ms = formatEventDateTime(INSTANT, 'ms', 'Asia/Singapore');
    // Noon SGT for all three (timezone is pinned to Asia/Singapore).
    expect(en).toContain('2024');
    expect(zh).toContain('年');
    expect(new Set([en, zh, ms]).size).toBe(3);
  });

  it('formatEventTime renders a clock time in SGT', () => {
    // 04:00Z -> 12:00 (noon) SGT
    expect(formatEventTime(INSTANT, 'en', 'Asia/Singapore')).toMatch(/12[:.]00/);
  });
});

describe('formatClockTime — floating booking/schedule slot (FR12, TZ-safe)', () => {
  // A booking slot of "13:00:00" must read as 1pm in EVERY runtime timezone.
  // The buggy predecessor (`formatEventTime(new Date('1970-01-01T13:00:00'))`) parses
  // the value as a local instant and then pins output to Asia/Singapore, so a
  // non-SG host (e.g. this suite runs under America/Los_Angeles in CI) shifts it
  // to a different hour. These assertions are the same in any runtime zone.
  it('preserves the wall-clock hour regardless of runtime timezone', () => {
    // 13:00 -> 1pm, never a shifted hour. Locale chooses the AM/PM rendering.
    expect(formatClockTime('13:00:00', 'en')).toMatch(/\b1[:.]00\s*pm/i);
    expect(formatClockTime('13:00:00', 'zh')).toContain('下午'); // Chinese PM marker
    expect(formatClockTime('13:00:00', 'zh')).toMatch(/1[:.]00/);
    expect(formatClockTime('13:00:00', 'ms')).toMatch(/1[:.]00/);
    // The shifted hour that the old SG-pinned path would produce here must NOT
    // appear (04:30 on this LA-runtime host; varies elsewhere, but never 1pm).
    expect(formatClockTime('13:00:00', 'en')).not.toMatch(/4[:.]30/);
  });

  it('accepts both HH:mm and HH:mm:ss and differs across locales', () => {
    expect(formatClockTime('09:05', 'en')).toBe(formatClockTime('09:05:00', 'en'));
    const en = formatClockTime('13:00:00', 'en');
    const zh = formatClockTime('13:00:00', 'zh');
    expect(en).not.toBe(zh);
  });

  it('honours formatter options (e.g. hourCycle)', () => {
    // schedules passes { hourCycle: 'h12' }; 13:00 -> a 1 o'clock rendering.
    expect(formatClockTime('13:00:00', 'en', { hourCycle: 'h12' })).toMatch(/\b1[:.]00/);
  });

  it('degrades gracefully on a missing/empty value (no throw)', () => {
    expect(() => formatClockTime(null, 'en')).not.toThrow();
    expect(() => formatClockTime(undefined, 'en')).not.toThrow();
  });
});

describe('formatCalendarDate — floating calendar day (FR12, TZ-safe)', () => {
  // `date-fns parse(…, new Date())` and `DateValue.toDate(getLocalTimeZone())`
  // both yield a Date at LOCAL midnight of the intended day. formatCalendarDate
  // re-anchors that day to UTC midnight so the rendered day never shifts, unlike
  // formatEventDate which pins to Asia/Singapore (correct only for real instants).
  const localMidnight = new Date(2024, 0, 15); // 15 Jan 2024, local midnight

  it('renders the intended calendar day, not shifted by the runtime zone', () => {
    expect(formatCalendarDate(localMidnight, 'en')).toBe('15 Jan 2024');
    expect(formatCalendarDate(localMidnight, 'zh')).toBe('2024年1月15日');
    expect(formatCalendarDate(localMidnight, 'ms')).toBe('15 Jan 2024');
  });

  it('honours dateStyle options used by the pickers', () => {
    expect(formatCalendarDate(localMidnight, 'en', { dateStyle: 'long' })).toBe('15 January 2024');
    expect(formatCalendarDate(localMidnight, 'ms', { dateStyle: 'long' })).toContain('Januari');
  });

  it('supports granular date parts without mixing them with dateStyle', () => {
    expect(
      formatCalendarDate(localMidnight, 'en', {
        day: 'numeric',
        month: 'short',
        year: '2-digit',
      }),
    ).toBe('15 Jan 24');
  });
});

describe('formatEventDateRange', () => {
  const a = '2026-12-17T02:00:00Z';
  const b = '2026-12-19T02:00:00Z';
  it('shows one date when both ends fall on the same day in Singapore', () => {
    expect(formatEventDateRange('2026-12-19T01:00:00Z', '2026-12-19T15:59:00Z', 'en', 'Asia/Singapore')).toBe('19 Dec');
    expect(formatEventDateRange(a, a, 'zh', 'Asia/Singapore')).toBe('12月17日');
    // 00:30 SGT on 19 Dec is still 18 Dec in UTC: the Singapore day wins
    expect(formatEventDateRange('2026-12-18T16:30:00Z', '2026-12-19T05:00:00Z', 'en', 'Asia/Singapore')).toBe('19 Dec');
    expect(formatEventDateRange('2026-12-18T15:30:00Z', '2026-12-19T05:00:00Z', 'en', 'Asia/Singapore')).toBe(
      '18–19 Dec',
    );
  });
  it('shares the month when it can, and spells both when it cannot', () => {
    expect(formatEventDateRange(a, b, 'en', 'Asia/Singapore')).toBe('17–19 Dec');
    // Intl puts thin spaces around the dash
    expect(
      formatEventDateRange('2026-11-28T02:00:00Z', '2026-12-02T02:00:00Z', 'en', 'Asia/Singapore').replace(/\s/g, ' '),
    ).toBe('28 Nov – 2 Dec');
    expect(formatEventDateRange(a, b, 'ms', 'Asia/Singapore')).toBe('17–19 Dis');
  });
  it('zh joins two full dates', () => {
    expect(formatEventDateRange(a, b, 'zh', 'Asia/Singapore')).toBe('12月17日–12月19日');
  });
});
