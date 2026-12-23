import { describe, expect, it } from 'vitest';
import { parseDate } from '@internationalized/date';
import { zoneDayStartMs } from './zone-day';

// The helper must give exactly what the library's toDate(zone) gives (it just never asks for the device zone).
const ZONES = [
  'Asia/Singapore',
  'UTC',
  'America/Los_Angeles',
  'America/New_York',
  'Europe/London',
  'Australia/Lord_Howe', // 30-minute DST shift
  'America/Havana', // midnight itself skipped / repeated
  'America/Santiago',
  'Pacific/Kiritimati', // UTC+14
  'Pacific/Pago_Pago', // UTC-11
];
const DAYS = [
  '2026-01-01',
  '2026-03-08',
  '2026-03-09',
  '2026-03-29',
  '2026-04-05',
  '2026-09-06',
  '2026-10-04',
  '2026-11-01',
  '2026-12-19',
  '2028-02-29',
];

describe('zoneDayStartMs', () => {
  it.each(ZONES)('matches the library for every sample day in %s, for the day and the next day', zone => {
    for (const day of DAYS) {
      expect(zoneDayStartMs(day, zone), `${zone} ${day}`).toBe(parseDate(day).toDate(zone).getTime());
      expect(zoneDayStartMs(day, zone, 1), `${zone} ${day} +1`).toBe(
        parseDate(day).add({ days: 1 }).toDate(zone).getTime(),
      );
    }
  });
  it('exact values: plain day, 23-hour and 25-hour days, a skipped and a repeated midnight', () => {
    const iso = (day: string, zone: string, off = 0) => new Date(zoneDayStartMs(day, zone, off)).toISOString();
    expect(iso('2026-12-19', 'Asia/Singapore')).toBe('2026-12-18T16:00:00.000Z');
    expect(iso('2026-03-08', 'America/Los_Angeles')).toBe('2026-03-08T08:00:00.000Z');
    expect(iso('2026-03-08', 'America/Los_Angeles', 1)).toBe('2026-03-09T07:00:00.000Z');
    expect(iso('2026-11-01', 'America/Los_Angeles', 1)).toBe('2026-11-02T08:00:00.000Z');
    expect(iso('2026-03-08', 'America/Havana')).toBe('2026-03-08T05:00:00.000Z'); // skipped midnight -> the later instant
    expect(iso('2026-11-01', 'America/Havana')).toBe('2026-11-01T04:00:00.000Z'); // repeated midnight -> the earlier instant
    expect(iso('2028-02-29', 'UTC', 1)).toBe('2028-03-01T00:00:00.000Z');
    expect(iso('2026-12-31', 'UTC', 1)).toBe('2027-01-01T00:00:00.000Z');
  });
});
