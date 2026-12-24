import { describe, expect, it } from 'vitest';
import { CalendarDate, CalendarDateTime, fromDate, toCalendarDate, toZoned } from '@internationalized/date';
import {
  calendarDateForDisplay,
  departureInstant,
  filterTimesAtOrAfterBookingCutoff,
  parseZincDate,
  singaporeToday,
  toZincDate,
} from './singapore';

describe('Singapore schedule clock', () => {
  it('uses the same Singapore day and cutoff in UTC SSR and LA runtimes', () => {
    const originalTimeZone = process.env.TZ;
    const now = new Date('2026-07-10T02:42:00Z'); // 10-Jul 10:42 SGT
    const times = ['08:30:00', '09:45:00', '13:42:00', '13:45:00', '14:00:00'];

    try {
      for (const runtimeTimeZone of ['UTC', 'America/Los_Angeles']) {
        process.env.TZ = runtimeTimeZone;
        expect(toZincDate(singaporeToday(now))).toBe('10-07-2026');
        expect(filterTimesAtOrAfterBookingCutoff('10-07-2026', times, now)).toEqual([
          '13:42:00',
          '13:45:00',
          '14:00:00',
        ]);
      }
    } finally {
      if (originalTimeZone == null) delete process.env.TZ;
      else process.env.TZ = originalTimeZone;
    }
  });

  it('uses the Singapore calendar day when UTC and LA are still on the previous day', () => {
    const instant = new Date('2026-07-09T16:01:00Z'); // 10-Jul 00:01 SGT; 09-Jul in UTC and LA
    expect(toZincDate(singaporeToday(instant))).toBe('10-07-2026');
  });

  it('preserves the displayed floating calendar day in UTC and LA runtimes', () => {
    const originalTimeZone = process.env.TZ;
    const date = parseZincDate('10-07-2026');

    try {
      for (const runtimeTimeZone of ['UTC', 'America/Los_Angeles']) {
        process.env.TZ = runtimeTimeZone;
        const displayed = calendarDateForDisplay(date);
        expect([displayed.getFullYear(), displayed.getMonth() + 1, displayed.getDate()]).toEqual([2026, 7, 10]);
      }
    } finally {
      if (originalTimeZone == null) delete process.env.TZ;
      else process.env.TZ = originalTimeZone;
    }
  });

  it('filters both sides of midnight and includes a departure exactly at the cutoff', () => {
    const now = new Date('2026-07-10T15:30:00Z'); // 10-Jul 23:30 SGT; cutoff is 11-Jul 02:30 SGT

    expect(filterTimesAtOrAfterBookingCutoff('10-07-2026', ['23:45:00'], now)).toEqual([]);
    expect(
      filterTimesAtOrAfterBookingCutoff(
        '11-07-2026',
        ['00:30:00', '02:29:00', '02:30:00', '02:31:00', '05:00:00'],
        now,
      ),
    ).toEqual(['02:30:00', '02:31:00', '05:00:00']);
  });

  it('round-trips Zinc calendar dates', () => {
    expect(toZincDate(parseZincDate('09-11-2026'))).toBe('09-11-2026');
  });
});

// The Singapore clock no longer goes through the library (it asks for the device zone first, which throws on some
// browsers: see singapore-detection.test.ts). It must still give exactly the answers the library gives.
describe('same answers as the library', () => {
  const ZONE = 'Asia/Singapore';
  const fields = (d: { era: string; year: number; month: number; day: number }) => [d.era, d.year, d.month, d.day];
  /** an instant on 15 June of an extended year (0 and negatives are BC): built with a full-year setter, never Date.UTC */
  const at = (year: number, hour: number) => {
    const t = new Date(0);
    t.setUTCFullYear(year, 5, 15);
    t.setUTCHours(hour, 34, 56, 789);
    return t;
  };

  it('singaporeToday: the day the library gives for every instant sampled (1900 - 2099, with milliseconds)', () => {
    const instants: number[] = [];
    // every 37 minutes over four days around New Year 2026 / 27 (both sides of Singapore midnight)
    for (let t = Date.UTC(2026, 11, 30); t < Date.UTC(2027, 0, 3); t += 37 * 60_000) instants.push(t);
    // a spread of days, hours, minutes, seconds and milliseconds
    for (let i = 0; i < 4000; i++)
      instants.push(
        Date.UTC(1900 + (i % 200), i % 12, (i % 27) + 1, i % 24, (i * 7) % 60, (i * 13) % 60, (i * 37) % 1000),
      );
    // the very last millisecond before and the first two after a Singapore midnight (and the 1981 clock change)
    for (const edge of [Date.UTC(2026, 11, 18, 16), Date.UTC(1981, 11, 31, 17)])
      instants.push(edge - 1, edge, edge + 1);
    expect(instants.length).toBe(4162);
    for (const ms of instants) {
      expect(fields(singaporeToday(new Date(ms))), new Date(ms).toISOString()).toEqual(
        fields(toCalendarDate(fromDate(new Date(ms), ZONE))),
      );
    }
  });
  it('singaporeToday for years 0-99 and years 1, 99, 100: the same day as the library, never 1900 years out', () => {
    for (const year of [1, 26, 99, 100, 1900]) {
      const mine = singaporeToday(at(year, 2)); // 02:34 UTC: still 15 June in Singapore
      expect(fields(mine), String(year)).toEqual(fields(toCalendarDate(fromDate(at(year, 2), ZONE))));
      expect(mine.toString(), String(year)).toBe(`${String(year).padStart(4, '0')}-06-15`);
    }
    // 16:34 UTC on 15 June 2026 is 00:34 on the 16th in Singapore
    expect(singaporeToday(at(2026, 16)).toString()).toBe('2026-06-16');
  });
  it('singaporeToday before year 1: the true BC day (the library itself answers "AD year 1" for every BC instant)', () => {
    // 1 BC is extended year 0, 6 BC is extended year -5: what a clock in Singapore reads on that instant
    expect(fields(singaporeToday(at(0, 1)))).toEqual(['BC', 1, 6, 15]);
    expect(fields(singaporeToday(at(-5, 1)))).toEqual(['BC', 6, 6, 15]); // 08:30 on 15 June (local mean time, +06:55:25)
    expect(fields(singaporeToday(at(-5, 23)))).toEqual(['BC', 6, 6, 16]); // 06:30 on the 16th
  });
  it('departureInstant: the instant the library gives for every departure sampled', () => {
    // zinc days (dd-MM-yyyy): today's trains, Singapore's old clock changes, a leap day, the last day of a year
    const days = [
      '22-12-2026',
      '31-12-2026',
      '29-02-2028',
      '15-06-1935',
      '01-09-1941',
      '15-06-1943',
      '31-12-1981',
      '01-01-1982',
    ];
    const times = ['00:00:00', '00:30:00', '08:30:00', '13:42:00', '23:59:59', '18:30'];
    expect(days.length * times.length).toBe(48);
    for (const day of days) {
      const date = parseZincDate(day);
      for (const time of times) {
        const [hour, minute, second = 0] = time.split(':').map(part => Number.parseInt(part, 10));
        const lib = toZoned(new CalendarDateTime(date.year, date.month, date.day, hour, minute, second), ZONE).toDate();
        expect(departureInstant(date, time).getTime(), `${day} ${time}`).toBe(lib.getTime());
      }
    }
  });
  it('departureInstant: exact values (a Singapore departure is its wall clock minus 8 hours today)', () => {
    expect(departureInstant(parseZincDate('10-07-2026'), '13:42:00').toISOString()).toBe('2026-07-10T05:42:00.000Z');
    expect(departureInstant(parseZincDate('10-07-2026'), '00:00:00').toISOString()).toBe('2026-07-09T16:00:00.000Z');
    expect(departureInstant(parseZincDate('10-07-2026'), '18:30').toISOString()).toBe('2026-07-10T10:30:00.000Z');
    // 15 June 1935 Singapore was at +07:20
    expect(departureInstant(parseZincDate('15-06-1935'), '13:42:00').toISOString()).toBe('1935-06-15T06:22:00.000Z');
    // 23:59:59 on 31 Dec 1981 never happened there (the clock jumped from 23:30 to 00:00): a skipped time takes the later instant
    expect(departureInstant(parseZincDate('31-12-1981'), '23:59:59').toISOString()).toBe('1981-12-31T16:29:59.000Z');
  });
  it('departureInstant: the calendar date keeps its era (a BC year counts backwards)', () => {
    for (const year of [1, 6, 44]) {
      // the library's own conversion of a floating wall-clock time, which keeps the era (its toZoned() does not under Node)
      const lib = new CalendarDateTime('BC', year, 6, 15, 13, 42).toDate(ZONE);
      expect(departureInstant(new CalendarDate('BC', year, 6, 15), '13:42:00').getTime(), String(year)).toBe(
        lib.getTime(),
      );
    }
    // 1 BC is extended year 0 and 6 BC is -5; Singapore kept local mean time (+06:55:25) until 1905
    expect(departureInstant(new CalendarDate('BC', 1, 6, 15), '13:42:00').toISOString()).toBe(
      '0000-06-15T06:46:35.000Z',
    );
    expect(departureInstant(new CalendarDate('BC', 6, 6, 15), '13:42:00').toISOString()).toBe(
      '-000005-06-15T06:46:35.000Z',
    );
  });
  it('departureInstant: a time that is not a real time of day (a hand-edited link) gives the instant the library gave, and never throws', () => {
    // /bookings/purchase?date=01-01-2035&time=xx : the purchase page load sends such a link back to the schedules, and
    // cannot show a throw. A part that is not a number counts as 0, and a time of day wraps within the day.
    const date = parseZincDate('01-01-2035');
    const handEdited = [
      'xx',
      '',
      'aa:bb',
      ':',
      '08:30:',
      'NaN:0',
      'xx:30',
      '08:xx',
      '8',
      '08',
      '25:00',
      '24:00',
      '23:60',
      '99',
      '-1:-2',
      '1e2:0',
      '0x10:00',
      '1:2:3:4',
      '08:99',
      '08:30:99',
      '24:30',
      '36:15:30',
      '-25:00',
      '-0:30',
      '08:-5',
      '00:00:86400',
      '48:00:00',
      '12:00:-3660',
    ];
    expect(handEdited.length).toBe(28);
    for (const time of handEdited) {
      // what the clock did before zone-day.ts, word for word
      const [hour, minute, second = 0] = time.split(':').map(part => Number.parseInt(part, 10));
      const lib = toZoned(
        new CalendarDateTime(date.year, date.month, date.day, hour, minute as number, second),
        ZONE,
      ).toDate();
      const mine = departureInstant(date, time);
      expect(Number.isNaN(mine.getTime()), JSON.stringify(time)).toBe(false);
      expect(mine.getTime(), JSON.stringify(time)).toBe(lib.getTime());
    }
    // a number far too large to be an hour still gives an instant (not the library's: it has its own limit there)
    for (const time of ['99999999999:00', '-99999999999:00', '99999999999999999999:00']) {
      expect(Number.isFinite(departureInstant(date, time).getTime()), time).toBe(true);
    }
    expect(departureInstant(date, 'xx').toISOString()).toBe('2034-12-31T16:00:00.000Z'); // 00:00 on 1 Jan 2035
    expect(departureInstant(date, 'aa:30').toISOString()).toBe('2034-12-31T16:30:00.000Z'); // 00:30
    expect(departureInstant(date, '25:00').toISOString()).toBe('2034-12-31T17:00:00.000Z'); // 01:00, the same day
    expect(departureInstant(date, '-1:-2').toISOString()).toBe('2035-01-01T14:58:00.000Z'); // 22:58, the same day
  });
});
