import { describe, expect, it } from 'vitest';
import { CalendarDateTime, fromDate, parseDate } from '@internationalized/date';
import { zoneDayOf, zoneDayStartMs, zoneWallMs } from './zone-day';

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

// The schedule clock (singapore.ts) uses the same helpers for a day + a time, and the other way round: an instant -> its day.
const TIMES = ['00:00:00', '00:30:00', '01:30:00', '02:00:00', '02:30:00', '03:00:00', '12:34:56', '23:59:59'];
/** an ISO day ('2026-12-19') as the helper takes it */
const dayOf = (day: string) => ({
  era: 'AD',
  year: Number(day.slice(0, 4)),
  month: Number(day.slice(5, 7)),
  day: Number(day.slice(8, 10)),
});
const timeOf = (time: string) => {
  const [hour, minute, second] = time.split(':').map(Number);
  return { hour, minute, second };
};
/** what the library gives for that wall clock, read with the device zone available */
const libWall = (day: string, time: string, zone: string) => {
  const d = dayOf(day);
  const t = timeOf(time);
  return new CalendarDateTime(d.year, d.month, d.day, t.hour, t.minute, t.second).toDate(zone).getTime();
};
/** an instant at hh:34:56.789 UTC on a day of an extended year (0 and negatives are BC): built with a full-year setter */
const at = (y: number, m: number, d: number, h: number) => {
  const t = new Date(0);
  t.setUTCFullYear(y, m - 1, d); // never Date.UTC: it would read years 0-99 as 1900-1999
  t.setUTCHours(h, 34, 56, 789);
  return t.getTime();
};
describe('zoneWallMs (a day at a wall-clock time) and zoneDayOf (the day of an instant)', () => {
  it.each(ZONES)('gives exactly what the library gives for every sample day at many times in %s', zone => {
    for (const day of DAYS) {
      for (const time of TIMES) {
        expect(zoneWallMs(dayOf(day), zone, timeOf(time)), `${zone} ${day} ${time}`).toBe(libWall(day, time, zone));
      }
    }
  });
  it('matches the library across real clock changes: skipped and repeated times, half-hour shifts, old offsets', () => {
    const cases: [string, string, string][] = [];
    for (const day of ['2026-03-08', '2026-11-01']) {
      // Havana moves its clocks at midnight, Los Angeles and Santiago in the small hours, Lord Howe by 30 minutes
      for (const time of [
        '00:00:00',
        '00:30:00',
        '00:59:59',
        '01:00:00',
        '01:30:00',
        '01:59:59',
        '02:00:00',
        '02:30:00',
        '03:00:00',
      ])
        for (const zone of ['America/Havana', 'America/Los_Angeles', 'America/Santiago', 'Australia/Lord_Howe'])
          cases.push([day, time, zone]);
    }
    // Singapore was not always at +08:00: +07:20 (1935), +07:30 (1941), +09:00 (1943), +08:00 from the last hour of 1981
    for (const day of ['1935-06-15', '1941-09-01', '1943-06-15', '1981-12-31', '1982-01-01'])
      for (const time of ['00:00:00', '23:59:59']) cases.push([day, time, 'Asia/Singapore']);
    // zone-day's own early years (local mean time, not a whole number of minutes)
    for (const day of EDGE_DAYS) cases.push([day, '13:42:17', 'Asia/Singapore'], [day, '13:42:17', 'UTC']);
    expect(cases.length).toBe(100);
    for (const [day, time, zone] of cases) {
      expect(zoneWallMs(dayOf(day), zone, timeOf(time)), `${zone} ${day} ${time}`).toBe(libWall(day, time, zone));
    }
  });
  it('exact values: a Singapore departure, a time that does not exist (the later instant) and one that happens twice (the earlier)', () => {
    const iso = (ms: number) => new Date(ms).toISOString();
    expect(iso(zoneWallMs(dayOf('2026-12-19'), 'Asia/Singapore', timeOf('13:42:00')))).toBe('2026-12-19T05:42:00.000Z');
    expect(iso(zoneWallMs(dayOf('2026-12-19'), 'Asia/Singapore', timeOf('00:00:00')))).toBe('2026-12-18T16:00:00.000Z');
    expect(zoneWallMs(dayOf('2026-12-19'), 'Asia/Singapore')).toBe(
      zoneDayStartMs(dayOf('2026-12-19'), 'Asia/Singapore'),
    );
    // Havana, 8 Mar 2026: 00:30 is skipped (00:00 -> 01:00), so it reads as 01:30, UTC-4
    expect(iso(zoneWallMs(dayOf('2026-03-08'), 'America/Havana', timeOf('00:30:00')))).toBe('2026-03-08T05:30:00.000Z');
    // Havana, 1 Nov 2026: 00:30 happens twice; the earlier one, UTC-4
    expect(iso(zoneWallMs(dayOf('2026-11-01'), 'America/Havana', timeOf('00:30:00')))).toBe('2026-11-01T04:30:00.000Z');
  });
  it.each(ZONES)('the day of an instant is the day the library gives, on both sides of midnight, in %s', zone => {
    const fields = (d: { era: string; year: number; month: number; day: number }) => [d.era, d.year, d.month, d.day];
    for (const day of DAYS) {
      const start = parseDate(day).toDate(zone).getTime();
      const next = parseDate(day).add({ days: 1 }).toDate(zone).getTime();
      // the last millisecond of the day before, the first two of this day, a time inside it, the last of this day, the first of the next
      for (const ms of [start - 1, start, start + 1, start + 53 * 60_000 + 743, next - 1, next]) {
        expect(fields(zoneDayOf(ms, zone)), `${zone} ${day} ${ms}`).toEqual(fields(fromDate(new Date(ms), zone)));
      }
    }
  });
  it('the day of an instant in years 1, 26, 99, 100, 1900 and 9999 is the day the library gives (never 1900 years out)', () => {
    let beforeChrist = 0;
    for (const [y, m, d] of [
      [1, 1, 1],
      [26, 6, 15],
      [99, 12, 31],
      [100, 1, 1],
      [1900, 1, 1],
      [9999, 6, 15],
    ])
      for (const zone of ['Asia/Singapore', 'UTC', 'America/Los_Angeles']) {
        for (const h of [1, 23]) {
          const ms = at(y, m, d, h);
          const mine = zoneDayOf(ms, zone);
          const lib = (({ era, year, month, day }) => ({ era, year, month, day }))(fromDate(new Date(ms), zone));
          if (mine.era === 'BC') {
            // 1 Jan 00:34 UTC is still 31 Dec 1 BC in Los Angeles: the month and day agree, the library's era does not (see below)
            beforeChrist++;
            expect([mine.month, mine.day], `${zone} ${y}-${m}-${d}T${h}`).toEqual([lib.month, lib.day]);
          } else {
            expect(mine, `${zone} ${y}-${m}-${d}T${h}`).toEqual(lib);
          }
        }
      }
    expect(beforeChrist).toBe(1);
  });
  it('the day of an instant before year 1 is the true BC day (the library itself answers "AD year 1" for every BC instant)', () => {
    // what a clock there reads on that instant (checked with Intl.DateTimeFormat itself)
    expect(zoneDayOf(at(-5, 6, 15, 1), 'UTC')).toEqual({ era: 'BC', year: 6, month: 6, day: 15 }); // 15 Jun 01:34
    expect(zoneDayOf(at(0, 6, 15, 1), 'UTC')).toEqual({ era: 'BC', year: 1, month: 6, day: 15 }); // 1 BC
    expect(zoneDayOf(at(-5, 6, 15, 1), 'Asia/Singapore')).toEqual({ era: 'BC', year: 6, month: 6, day: 15 }); // 08:30 local mean time
    expect(zoneDayOf(at(-5, 6, 15, 23), 'Asia/Singapore')).toEqual({ era: 'BC', year: 6, month: 6, day: 16 }); // 06:30 on the 16th
    expect(zoneDayOf(at(0, 6, 15, 1), 'America/Los_Angeles')).toEqual({ era: 'BC', year: 1, month: 6, day: 14 }); // 17:41 on the 14th
  });
});
