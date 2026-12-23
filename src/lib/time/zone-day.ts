/**
 * Start of a calendar day in an EXPLICIT time zone, as epoch milliseconds, using only
 * `Intl.DateTimeFormat(..., { timeZone })`. The default-zone constructor is never touched: `@internationalized/date`
 * asks for the device zone first (`getLocalTimeZone()`), which throws on the same devices where the viewer zone
 * falls back to Singapore, and that made a date-filtered /audit impossible to load.
 *
 * Same rules as the library's `toDate(zone)` ('compatible'): a midnight that is repeated (clocks go back) takes the
 * earlier instant, a midnight that is skipped (clocks go forward) takes the later one.
 */
const DAY_MS = 86_400_000;

function wallParts(ts: number, zone: string): number {
  const p = new Intl.DateTimeFormat('en-US', {
    timeZone: zone,
    hourCycle: 'h23',
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    hour: 'numeric',
    minute: 'numeric',
    second: 'numeric',
  }).formatToParts(new Date(ts));
  const get = (t: string) => Number(p.find(x => x.type === t)!.value);
  // wall clock read as if it were UTC
  return Date.UTC(get('year'), get('month') - 1, get('day'), get('hour'), get('minute'), get('second'));
}

function offsetAt(ts: number, zone: string): number {
  return wallParts(Math.floor(ts / 1000) * 1000, zone) - Math.floor(ts / 1000) * 1000;
}

/** y-m-d 00:00 in `zone` as epoch ms. `dayOffset` moves the calendar date first (1 = the next calendar day). */
export function zoneDayStartMs(day: string, zone: string, dayOffset = 0): number {
  const [y, m, d] = day.split('-').map(Number);
  const wall = Date.UTC(y, m - 1, d + dayOffset); // the wanted wall clock, read as UTC
  const before = wall - offsetAt(wall - DAY_MS, zone);
  const after = wall - offsetAt(wall + DAY_MS, zone);
  const candidates = before === after ? [before] : [before, after];
  const valid = candidates.filter(ts => wallParts(ts, zone) === wall);
  if (valid.length > 0) return valid[0]; // one answer, or a repeated midnight: the earlier
  return Math.max(before, after); // a skipped midnight: the later
}
