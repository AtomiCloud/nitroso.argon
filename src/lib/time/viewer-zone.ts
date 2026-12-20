/** Pure validation shared by cookies, SSR and the browser. Never trust a cookie as an Intl option. */
export const TIME_ZONE_COOKIE = 'tz';
export const SINGAPORE_ZONE = 'Asia/Singapore';

/** Hidden sizing text, independent of the viewer zone. Includes a longest GMT
 * label and two digits of slack for date/hour changes at the viewer boundary. */
export function reserveEventTime(text: string, labels = 1): string {
  return text + ' GMT+14:00 00'.repeat(labels);
}

export function validTimeZone(value: unknown): string | null {
  if (typeof value !== 'string' || value.length > 100 || !/^[A-Za-z0-9_+\-/]+$/.test(value)) return null;
  try {
    return new Intl.DateTimeFormat('en-US', { timeZone: value }).resolvedOptions().timeZone;
  } catch {
    return null;
  }
}

/** Offset at this instant, including daylight saving. */
export function zoneOffset(value: Date, timeZone: string): string {
  return new Intl.DateTimeFormat('en-US', { timeZone, timeZoneName: 'longOffset' })
    .formatToParts(value)
    .find(p => p.type === 'timeZoneName')!.value;
}

/** A short label only when the event's offset differs from Singapore's. */
export function eventZoneLabel(value: Date, timeZone: string): string {
  if (zoneOffset(value, timeZone) === zoneOffset(value, SINGAPORE_ZONE)) return '';
  return new Intl.DateTimeFormat('en-US', { timeZone, timeZoneName: 'short' })
    .formatToParts(value)
    .find(p => p.type === 'timeZoneName')!.value;
}
