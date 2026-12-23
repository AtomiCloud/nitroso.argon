/**
 * Start of a calendar day in an EXPLICIT time zone, as epoch milliseconds, using only
 * `Intl.DateTimeFormat(..., { timeZone })`. The default-zone constructor is never touched: `@internationalized/date`
 * asks for the device zone first (`getLocalTimeZone()`), which throws on the same devices where the viewer zone
 * falls back to Singapore, and that made a date-filtered /audit impossible to load.
 *
 * Same rules as the library's `toDate(zone)` ('compatible'): a midnight that is repeated (clocks go back) takes the
 * earlier instant, a midnight that is skipped (clocks go forward) takes the later one. The day is a library calendar
 * date, so its limits (e.g. the next day of 9999-12-31) are the library's own. Years are built with a full-year setter:
 * `Date.UTC(y, ...)` would read years 0-99 as 1900-1999.
 */
const DAY_MS = 86_400_000;

type Day = { era: string; year: number; month: number; day: number };

function utcMs(year: number, month: number, day: number, hour = 0, minute = 0, second = 0): number {
  const t = new Date(0);
  t.setUTCFullYear(year, month - 1, day);
  t.setUTCHours(hour, minute, second, 0);
  return t.getTime();
}

/** The wall clock of an instant in `zone`, read as if it were UTC. */
function wallAsUtc(ts: number, zone: string): number {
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
  const year = Number(get('year'));
  const extendedYear = get('era').startsWith('B') ? 1 - year : year; // BC years count backwards, as in the library
  return utcMs(
    extendedYear,
    Number(get('month')),
    Number(get('day')),
    Number(get('hour')),
    Number(get('minute')),
    Number(get('second')),
  );
}

function offsetAt(ts: number, zone: string): number {
  const whole = Math.floor(ts / 1000) * 1000;
  return wallAsUtc(whole, zone) - whole;
}

/** 00:00 of this calendar day in `zone`, as epoch ms. */
export function zoneDayStartMs(date: Day, zone: string): number {
  const extendedYear = date.era === 'BC' ? 1 - date.year : date.year;
  const wall = utcMs(extendedYear, date.month, date.day); // the wanted wall clock, read as UTC
  const before = wall - offsetAt(wall - DAY_MS, zone);
  const after = wall - offsetAt(wall + DAY_MS, zone);
  const candidates = before === after ? [before] : [before, after];
  const valid = candidates.filter(ts => wallAsUtc(ts, zone) === wall);
  if (valid.length > 0) return valid[0]; // one answer, or a repeated midnight: the earlier
  return Math.max(before, after); // a skipped midnight: the later
}
