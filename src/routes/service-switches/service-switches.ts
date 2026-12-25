// Pure helpers for the "Service switches" admin page: the two switches, the reason rule and the
// refusal codes zinc answers. Kept apart from the page so each rule can be tested on its own.
import type { ServiceSwitchKey, ServiceSwitchesAdminRes, ServiceSwitchStateRes } from '$lib/api/core/data-contracts';

/** zinc: a reason of 3-500 characters is required for every flip. */
export const REASON_MIN = 3;
export const REASON_MAX = 500;

/** How many history lines the page shows (zinc sends at most 50, newest first). */
export const HISTORY_SHOWN = 20;

export interface SwitchCard {
  /** the zinc key, also the PUT path segment */
  key: ServiceSwitchKey;
  /** i18n prefix under serviceSwitches.* */
  i18n: 'deposits' | 'newBookings';
  /** which part of the admin answer holds this switch */
  field: 'deposits' | 'newBookings';
}

export const CARDS: SwitchCard[] = [
  { key: 'deposits', i18n: 'deposits', field: 'deposits' },
  { key: 'new_bookings', i18n: 'newBookings', field: 'newBookings' },
];

/** The text counts after trimming, as it is sent. */
export function reasonProblem(reason: string): 'short' | 'long' | null {
  const n = reason.trim().length;
  if (n < REASON_MIN) return 'short';
  if (n > REASON_MAX) return 'long';
  return null;
}

export const reasonOk = (reason: string): boolean => reasonProblem(reason) === null;

/** The body of `PUT Service/switches/{key}`: `enabled` is the state AFTER the flip. */
export function flipBody(enabled: boolean, reason: string): { enabled: boolean; reason: string } {
  return { enabled, reason: reason.trim() };
}

/** A missing answer or a missing switch reads as open (zinc: no row = enabled). */
export const stateOf = (res: ServiceSwitchesAdminRes | null | undefined, card: SwitchCard): ServiceSwitchStateRes =>
  res?.[card.field] ?? { enabled: true, changedAt: null, changedBy: null, reason: null };

/** The newest lines first, at most HISTORY_SHOWN. */
export const shownHistory = (res: ServiceSwitchesAdminRes | null | undefined) =>
  (res?.history ?? []).slice(0, HISTORY_SHOWN);

/**
 * zinc answers 409 `unchanged` when the switch is already in the state asked for (someone else flipped it
 * first). That is the only 409 of the route; every other failure uses the page's own failure text.
 */
export function flipErrorKey(
  e: { status?: number | null; type?: string | null } | null | undefined,
): string | undefined {
  const code = typeof e?.type === 'string' ? e.type.split('/').pop() : undefined;
  return e?.status === 409 || code === 'unchanged' ? 'serviceSwitches.errors.unchanged' : undefined;
}
