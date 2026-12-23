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
// years the audit accepts from a URL: 0-99 must not become 1900-1999, and the top of the range clamps like the library
const EDGE_DAYS = [
  '0001-01-01',
  '0001-12-31',
  '0099-12-31',
  '0100-01-01',
  '0100-02-28',
  '1900-01-01',
  '1900-12-31',
  '9999-01-01',
  '9999-12-31',
];

const lib = (day: string, zone: string) => parseDate(day).toDate(zone).getTime();
const libNext = (day: string, zone: string) => parseDate(day).add({ days: 1 }).toDate(zone).getTime();
const mine = (day: string, zone: string) => zoneDayStartMs(parseDate(day), zone);
const mineNext = (day: string, zone: string) => zoneDayStartMs(parseDate(day).add({ days: 1 }), zone);

describe('zoneDayStartMs', () => {
  it.each(ZONES)('matches the library for every sample day in %s, for the day and the next day', zone => {
    for (const day of DAYS) {
      expect(mine(day, zone), `${zone} ${day}`).toBe(lib(day, zone));
      expect(mineNext(day, zone), `${zone} ${day} +1`).toBe(libNext(day, zone));
    }
  });
  it.each(ZONES)(
    'matches the library for years 1, 99, 100, 1900 and 9999 in %s, for the day and the next day',
    zone => {
      for (const day of EDGE_DAYS) {
        expect(mine(day, zone), `${zone} ${day}`).toBe(lib(day, zone));
        expect(mineNext(day, zone), `${zone} ${day} +1`).toBe(libNext(day, zone));
      }
    },
  );
  it('exact values: plain day, 23-hour and 25-hour days, a skipped and a repeated midnight', () => {
    const iso = (ms: number) => new Date(ms).toISOString();
    expect(iso(mine('2026-12-19', 'Asia/Singapore'))).toBe('2026-12-18T16:00:00.000Z');
    expect(iso(mine('2026-03-08', 'America/Los_Angeles'))).toBe('2026-03-08T08:00:00.000Z');
    expect(iso(mineNext('2026-03-08', 'America/Los_Angeles'))).toBe('2026-03-09T07:00:00.000Z');
    expect(iso(mineNext('2026-11-01', 'America/Los_Angeles'))).toBe('2026-11-02T08:00:00.000Z');
    expect(iso(mine('2026-03-08', 'America/Havana'))).toBe('2026-03-08T05:00:00.000Z'); // skipped midnight -> the later instant
    expect(iso(mine('2026-11-01', 'America/Havana'))).toBe('2026-11-01T04:00:00.000Z'); // repeated midnight -> the earlier instant
    expect(iso(mineNext('2028-02-29', 'UTC'))).toBe('2028-03-01T00:00:00.000Z');
    expect(iso(mineNext('2026-12-31', 'UTC'))).toBe('2027-01-01T00:00:00.000Z');
  });
  it('exact values for early years (never 1900 years late) and the clamped top of the range', () => {
    const iso = (ms: number) => new Date(ms).toISOString();
    expect(iso(mine('0001-01-01', 'UTC'))).toBe('0001-01-01T00:00:00.000Z');
    expect(iso(mineNext('0001-01-01', 'UTC'))).toBe('0001-01-02T00:00:00.000Z');
    expect(iso(mine('0099-12-31', 'UTC'))).toBe('0099-12-31T00:00:00.000Z');
    expect(iso(mineNext('0099-12-31', 'UTC'))).toBe('0100-01-01T00:00:00.000Z');
    expect(iso(mine('0001-01-01', 'Asia/Singapore'))).toBe('0000-12-31T17:04:35.000Z'); // local mean time before 1901
    expect(iso(mineNext('9999-12-31', 'UTC'))).toBe(iso(libNext('9999-12-31', 'UTC')));
  });
});
