/**
 * Calendar-day conversions in an EXPLICIT time zone, using only `Intl.DateTimeFormat(..., { timeZone })`. The
 * default-zone constructor is never touched: `@internationalized/date` asks for the device zone first
 * (`getLocalTimeZone()`) on every conversion, even with an explicit zone, which throws on the same devices where the
 * viewer zone falls back to Singapore. That made a date-filtered /audit impossible to load (#482, #488) and threw in the
 * Singapore schedule clock (the purchase page load, schedules, partners, pnl, stats, analysis).
 *
 * Same rules as the library's `toDate(zone)` ('compatible'): a wall-clock time that is repeated (clocks go back) takes
 * the earlier instant, one that is skipped (clocks go forward) takes the later one. The day is a library calendar
 * date, so its limits (e.g. the next day of 9999-12-31) are the library's own. Years are built with a full-year setter:
 * `Date.UTC(y, ...)` would read years 0-99 as 1900-1999.
 */
const DAY_MS = 86_400_000;

type Day = { era: string; year: number; month: number; day: number };
export type { Day };
export type WallTime = { hour: number; minute: number; second: number };

const MIDNIGHT: WallTime = { hour: 0, minute: 0, second: 0 };

function utcMs(year: number, month: number, day: number, hour = 0, minute = 0, second = 0): number {
  const t = new Date(0);
  t.setUTCFullYear(year, month - 1, day);
  t.setUTCHours(hour, minute, second, 0);
  return t.getTime();
}

/** BC years count backwards, as in the library: 1 BC is extended year 0. */
const extendedYear = (date: Day): number => (date.era === 'BC' ? 1 - date.year : date.year);

/** The wall clock of an instant in `zone`: the calendar day and the time as they read on a clock there. */
function wallParts(ts: number, zone: string): Day & WallTime {
  const p = new Intl.DateTimeFormat('en-US', {
    timeZone: zone,
    hourCycle: 'h23',
    era: 'short',
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    hour: 'numeric',
    minute: 'numeric',
    second: 'numeric',
  }).formatToParts(new Date(ts));
  const get = (t: string) => p.find(x => x.type === t)!.value;
  return {
    era: get('era').startsWith('B') ? 'BC' : 'AD', // Firefox returns B instead of BC
    year: Number(get('year')),
    month: Number(get('month')),
    day: Number(get('day')),
    hour: Number(get('hour')),
    minute: Number(get('minute')),
    second: Number(get('second')),
  };
}

/** The wall clock of an instant in `zone`, read as if it were UTC. */
function wallAsUtc(ts: number, zone: string): number {
  const w = wallParts(ts, zone);
  return utcMs(extendedYear(w), w.month, w.day, w.hour, w.minute, w.second);
}

function offsetAt(ts: number, zone: string): number {
  const whole = Math.floor(ts / 1000) * 1000;
  return wallAsUtc(whole, zone) - whole;
}

/** The calendar day an instant falls on in `zone`. */
export function zoneDayOf(ms: number, zone: string): Day {
  const { era, year, month, day } = wallParts(ms, zone);
  return { era, year, month, day };
}

/**
 * The instant of a wall-clock time in `zone`, as epoch ms: a calendar day at `time` (midnight when no time is given).
 */
export function zoneWallMs(date: Day, zone: string, time: WallTime = MIDNIGHT): number {
  const wall = utcMs(extendedYear(date), date.month, date.day, time.hour, time.minute, time.second); // the wanted wall clock, read as UTC
  const before = wall - offsetAt(wall - DAY_MS, zone);
  const after = wall - offsetAt(wall + DAY_MS, zone);
  const candidates = before === after ? [before] : [before, after];
  const valid = candidates.filter(ts => wallAsUtc(ts, zone) === wall);
  if (valid.length > 0) return valid[0]; // one answer, or a repeated wall clock: the earlier
  return Math.max(before, after); // a skipped wall clock: the later
}

/** 00:00 of this calendar day in `zone`, as epoch ms. */
export function zoneDayStartMs(date: Day, zone: string): number {
  return zoneWallMs(date, zone);
}
