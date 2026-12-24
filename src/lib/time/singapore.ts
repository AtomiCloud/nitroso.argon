import { CalendarDate } from '@internationalized/date';
import { zoneDayOf, zoneWallMs } from './zone-day';

export const SINGAPORE_TIME_ZONE = 'Asia/Singapore';
export const BOOKING_CUTOFF_MINUTES = 3 * 60;

/**
 * The Singapore calendar day containing an absolute instant.
 *
 * Read through `zone-day.ts` (an explicit-zone `Intl` formatter only), not through the library's
 * `fromDate(now, zone)`: the library asks for the DEVICE zone on every conversion first, and that lookup throws on
 * some browsers, which broke every page that starts from "today in Singapore".
 */
export function singaporeToday(now: Date = new Date()): CalendarDate {
  const d = zoneDayOf(now.getTime(), SINGAPORE_TIME_ZONE);
  return new CalendarDate(d.era, d.year, d.month, d.day);
}

/** Zinc's date wire format is dd-MM-yyyy. */
export function toZincDate(date: CalendarDate): string {
  return `${String(date.day).padStart(2, '0')}-${String(date.month).padStart(2, '0')}-${date.year}`;
}

export function parseZincDate(value: string): CalendarDate {
  const [day, month, year] = value.split('-').map(part => Number.parseInt(part, 10));
  return new CalendarDate(year, month, day);
}

/**
 * `formatCalendarDate` reads a Date's runtime-local calendar fields. Preserve
 * the floating CalendarDate fields rather than converting midnight SGT into
 * an absolute instant, which would display as the previous day in UTC/LA.
 */
export function calendarDateForDisplay(date: Pick<CalendarDate, 'year' | 'month' | 'day'>): Date {
  return new Date(date.year, date.month - 1, date.day);
}

/**
 * The absolute instant a departure happens (travel date+time are SGT wall-clock).
 *
 * Read through `zone-day.ts` for the same reason as `singaporeToday`: the library's `toZoned(...)` asks for the
 * device zone first. Same answer as before: the floating calendar fields, era included, and the same 'compatible'
 * rule for a repeated or skipped wall-clock time.
 *
 * A time that is not a real time of day (a hand-edited link, `time=xx`) never throws, exactly as before: a part that
 * is not a number counts as 0, and a time of day wraps within the day ("25:00" is 01:00 of that day). The purchase
 * page load relies on an answer: it sends such a link back to the schedules instead of failing.
 */
export function departureInstant(date: CalendarDate, time: string): Date {
  const [hour = 0, minute = 0, second = 0] = time.split(':').map(part => Number.parseInt(part, 10) || 0);
  const secondOfDay = (((hour * 3_600 + minute * 60 + second) % 86_400) + 86_400) % 86_400;
  return new Date(
    zoneWallMs({ era: date.era, year: date.year, month: date.month, day: date.day }, SINGAPORE_TIME_ZONE, {
      hour: Math.floor(secondOfDay / 3_600),
      minute: Math.floor((secondOfDay % 3_600) / 60),
      second: secondOfDay % 60,
    }),
  );
}

/**
 * Keep departures at or after the booking cutoff. Comparing absolute
 * instants (rather than time-only strings) also handles a cutoff that crosses
 * midnight into the selected date.
 */
export function filterTimesAtOrAfterBookingCutoff(
  date: string,
  times: string[],
  now: Date = new Date(),
  cutoffMinutes: number = BOOKING_CUTOFF_MINUTES,
): string[] {
  const scheduleDate = parseZincDate(date);
  const cutoff = now.getTime() + cutoffMinutes * 60_000;
  return times.filter(time => departureInstant(scheduleDate, time).getTime() >= cutoff);
}
