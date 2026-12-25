import type { SchedulePrincipalRes, TimingRes } from '$lib/api/core/data-contracts';
import { parse, format } from 'date-fns';

/**
 * "Awaiting release" = KTMB has not opened this date/time/direction yet.
 *
 * Customers may still pre-order such trips, so this is only used to *label*
 * them. zinc's Schedule API lists the open dates; a date with no row, or a
 * time in that row's excluded list for the direction, is not released
 * (KTMB shows not-yet-released months as "no trains", which zinc stores as
 * every time excluded).
 */

export type ReleaseDirection = 'JToW' | 'WToJ';

/** Schedule rows keyed by their 'dd-mm-yyyy' date. */
export type ScheduleByDate = Record<string, SchedulePrincipalRes>;

const ZINC_DATE = 'dd-MM-yyyy';

/** Index schedule rows by date. Rows without a date are ignored. */
export function indexSchedule(rows: SchedulePrincipalRes[] | null | undefined): ScheduleByDate {
  const out: ScheduleByDate = {};
  for (const row of rows ?? []) {
    if (row.date) out[row.date] = row;
  }
  return out;
}

/**
 * A row from the per-date detail endpoint (GET /Schedule/{Date}) as the
 * ScheduleByDate a range call would give. zinc synthesizes {confirmed:false,
 * excluded:[]} when no row exists — KTMB has not released the date — so an
 * unconfirmed row is dropped and reads as "no row" to isAwaitingRelease.
 */
export function detailSchedule(row: SchedulePrincipalRes | null | undefined): ScheduleByDate {
  if (row?.confirmed !== true) return {};
  return indexSchedule([row]);
}

/**
 * True when the whole date/direction is unreleased: no row for the date, or
 * every standard timing excluded for the direction (how zinc stores KTMB's
 * "no trains" for a not-yet-released month). `timings` is the direction's full
 * standard timing list; with no timings there is nothing to exclude.
 */
export function isDirectionAwaitingRelease(
  schedule: ScheduleByDate,
  date: string,
  direction: string | null | undefined,
  timings: string[],
): boolean {
  const row = schedule[date];
  if (row == null) return true;
  const excluded = (direction === 'JToW' ? row.jToWExcluded : row.wToJExcluded) ?? [];
  return timings.length > 0 && timings.every(t => excluded.includes(t));
}

/** True when `time` ('HH:mm:ss') on `date` ('dd-mm-yyyy') is not released for `direction`. */
export function isAwaitingRelease(
  schedule: ScheduleByDate,
  date: string,
  time: string,
  direction: string | null | undefined,
): boolean {
  const row = schedule[date];
  if (row == null) return true;
  const excluded = (direction === 'JToW' ? row.jToWExcluded : row.wToJExcluded) ?? [];
  return excluded.includes(time);
}

/**
 * Times zinc does not sell on a date KTMB has not opened yet, because KTMB does
 * not run them on that weekday. Only the per-date detail endpoint says so.
 */
export function notSoldTimes(
  row: SchedulePrincipalRes | null | undefined,
  direction: string | null | undefined,
): string[] {
  return (direction === 'JToW' ? row?.jToWNotSold : direction === 'WToJ' ? row?.wToJNotSold : null) ?? [];
}

/** Only Pending bookings are labelled: later statuses are already past the wait. */
export function shouldLabelBooking(
  booking: { status?: string | null; date?: string | null; time?: string | null; direction?: string | null },
  schedule: ScheduleByDate,
): boolean {
  if (booking.status !== 'Pending' || !booking.date || !booking.time) return false;
  return isAwaitingRelease(schedule, booking.date, booking.time, booking.direction);
}

/** Each direction's full standard timing list; a direction that could not be read is left out. */
export type Timetables = Partial<Record<ReleaseDirection, string[]>>;

/** Both directions' timetables. Never rejects: a failed read leaves that direction out. */
export async function loadTimetables(api: {
  vTimingDetail: (direction: string, version: string) => Promise<{ data: TimingRes }>;
}): Promise<Timetables> {
  const out: Timetables = {};
  await Promise.all(
    (['JToW', 'WToJ'] as const).map(async direction => {
      try {
        out[direction] = (await api.vTimingDetail(direction, '1')).data.principal.timings ?? [];
      } catch (e) {
        console.error(e);
      }
    }),
  );
  return out;
}

/**
 * What to say about a trip that waits on KTMB:
 * - 'awaiting': KTMB has not opened the date/direction yet;
 * - 'not-running': the date is open (confirmed, and other trains run that way),
 *   but KTMB does not list this train on it;
 * - null: nothing to say. Also when the timetable is unknown, because then an
 *   excluded time could mean either.
 */
export function tripReleaseLabel(
  trip: { date: string; time: string; direction?: string | null },
  schedule: ScheduleByDate,
  timetables: Timetables,
): 'awaiting' | 'not-running' | null {
  const { date, time, direction } = trip;
  if (!isAwaitingRelease(schedule, date, time, direction)) return null;
  if (schedule[date]?.confirmed !== true) return 'awaiting';
  const timings = timetables[direction as ReleaseDirection] ?? [];
  if (timings.length === 0) return null;
  return isDirectionAwaitingRelease(schedule, date, direction, timings) ? 'awaiting' : 'not-running';
}

/** tripReleaseLabel for a booking: only Pending ones are labelled. */
export function bookingReleaseLabel(
  booking: { status?: string | null; date?: string | null; time?: string | null; direction?: string | null },
  schedule: ScheduleByDate,
  timetables: Timetables,
): 'awaiting' | 'not-running' | null {
  if (!shouldLabelBooking(booking, schedule)) return null;
  const { date, time, direction } = booking;
  return tripReleaseLabel({ date: date as string, time: time as string, direction }, schedule, timetables);
}

/** Smallest and largest 'dd-mm-yyyy' dates, or null when there are none / none parse. */
export function dateSpan(dates: string[]): { from: string; to: string } | null {
  const parsed = dates
    .map(d => parse(d, ZINC_DATE, new Date(0)))
    .filter(d => !Number.isNaN(d.getTime()))
    .sort((a, b) => a.getTime() - b.getTime());
  if (parsed.length === 0) return null;
  return { from: format(parsed[0], ZINC_DATE), to: format(parsed[parsed.length - 1], ZINC_DATE) };
}
