import { describe, expect, it } from 'vitest';
import { validTimeZone } from './viewer-zone';
import {
  formatEventDate,
  formatEventDateTime,
  formatEventDateRange,
  formatEventTime,
  formatSingaporeBusinessDate,
  formatSingaporeBusinessDateRange,
  formatSingaporeBusinessEffectiveAt,
} from '$lib/i18n/format';

const owner = '2026-12-20T05:53:26Z';
const pacific = 'America/Los_Angeles';
const singapore = 'Asia/Singapore';

describe('event instants in the viewer zone', () => {
  it('shows the owner’s actual event time, while Singapore keeps its existing label', () => {
    expect(formatEventDateTime(owner, 'en', pacific)).toBe('19 Dec 2026, 9:53 pm PST');
    expect(formatEventDateTime(owner, 'en', singapore)).toBe('20 Dec 2026, 1:53 pm');
    expect(formatEventDate(owner, 'en', pacific)).toBe('19 Dec 2026');
    expect(formatEventTime(owner, 'en', pacific)).toBe('9:53 pm PST');
  });
  it('compares offsets, not zone names: Kuala Lumpur and Perth need no label', () => {
    for (const zone of ['Asia/Kuala_Lumpur', 'Australia/Perth']) {
      expect(formatEventDateTime(owner, 'en', zone)).toBe('20 Dec 2026, 1:53 pm');
    }
  });
  it('uses a GMT fallback for zones with no short US abbreviation', () => {
    expect(formatEventDateTime(owner, 'en', 'Asia/Kolkata')).toBe('20 Dec 2026, 11:23 am GMT+5:30');
  });
  it('gets daylight saving from each instant, in every language', () => {
    for (const locale of ['en', 'zh', 'ms'] as const) {
      expect(formatEventDateTime(owner, locale, pacific)).toMatch(/PST$/);
      expect(formatEventDateTime('2026-07-20T05:53:26Z', locale, pacific)).toMatch(/PDT$/);
    }
    expect(formatEventDateTime(owner, 'zh', pacific)).toBe('2026年12月19日 下午9:53 PST');
    expect(formatEventDateTime(owner, 'ms', pacific)).toBe('19 Dis 2026, 9:53 PTG PST');
  });
  it('uses viewer days in ranges without a time-zone suffix', () => {
    expect(formatEventDateRange('2026-12-19T07:30:00Z', '2026-12-19T08:30:00Z', 'en', pacific)).toBe('18–19 Dec');
    expect(formatEventDateRange('2026-12-19T07:30:00Z', '2026-12-19T08:30:00Z', 'en', singapore)).toBe('19 Dec');
  });
  it('keeps Singapore business labels independent of the viewer', () => {
    expect(formatSingaporeBusinessDate(owner, 'en')).toBe('20 Dec 2026');
    expect(formatSingaporeBusinessDateRange(owner, owner, 'en')).toBe('20 Dec');
  });
});

describe('untrusted time-zone cookie', () => {
  it('ignores missing, hostile and invalid values before they reach Intl', () => {
    for (const value of [
      undefined,
      null,
      '',
      '../etc/passwd',
      '<script>',
      'Invalid/Zone',
      'Asia/Singapore;Secure',
      'x'.repeat(101),
    ]) {
      expect(validTimeZone(value)).toBeNull();
    }
    expect(validTimeZone(pacific)).toBe(pacific);
    expect(validTimeZone(singapore)).toBe(singapore);
    expect(validTimeZone('UTC')).toBe('UTC');
    expect(validTimeZone('Etc/GMT-8')).toBe('Etc/GMT-8');
  });
});

describe('invoice business effective days under a Pacific viewer', () => {
  it('preserves the typed Singapore midnight day, while createdAt is a viewer event', () => {
    const midnight = '2026-10-31T16:00:00Z';
    expect(formatEventDate(midnight, 'en', pacific)).toBe('31 Oct 2026');
    expect(formatSingaporeBusinessEffectiveAt(midnight, 'en', 'Singapore time')).toBe('1 Nov 2026');
  });
  it('does not hide the time for an immediate, non-midnight change', () => {
    expect(formatSingaporeBusinessEffectiveAt(owner, 'en', 'Singapore time')).toBe(
      '20 Dec 2026, 1:53 pm Singapore time',
    );
    expect(formatEventDateTime(owner, 'en', pacific)).toBe('19 Dec 2026, 9:53 pm PST');
  });
});
