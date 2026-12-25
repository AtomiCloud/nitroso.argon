/**
 * BunnyBooker service switches (pause deposits / pause new bookings), as the browser sees them.
 *
 * zinc answers both in one anonymous read, GET Service/switches {depositsEnabled, newBookingsEnabled}: the
 * effective value, i.e. the config flag AND the admin's database switch. An older zinc has no such route; then
 * the same two values come from the reads it always had (config only):
 *   - Payment:DepositsEnabled     -> GET Payment/limits    `depositsEnabled`
 *   - Booking:NewBookingsEnabled  -> GET Booking/availability `newBookingsEnabled`
 * When off, zinc refuses a NEW top-up (409 `deposits_disabled`) / NEW booking (409 `bookings_disabled`).
 * Viewing, cancelling and withdrawing stay open, so only the entry points that START a top-up or a
 * booking read this.
 *
 * A missing field (an older zinc) means ENABLED, and so does a failed read: the screen must never
 * lock a customer out because a status read hiccuped (zinc enforces the real rule on every request).
 * The status is shared and cached for 10 seconds, so every page can ask without hammering the API; a
 * refusal (409) closes the switch at once, whatever the cache says.
 */
import { get, writable } from 'svelte/store';
import type { Api } from '$lib/api/core/Api';
import type { BookingAvailabilityRes, PaymentLimitsRes, ServiceSwitchesRes } from '$lib/api/core/data-contracts';
import { toResult } from '$lib/utility';

export interface ServiceStatus {
  depositsEnabled: boolean;
  newBookingsEnabled: boolean;
}

export const OPEN: ServiceStatus = { depositsEnabled: true, newBookingsEnabled: true };

/** Only an explicit `false` closes a switch: a missing / null / malformed field is "enabled". */
export const depositsEnabledOf = (limits: Pick<PaymentLimitsRes, 'depositsEnabled'> | null | undefined): boolean =>
  limits?.depositsEnabled !== false;

/** The public `Service/switches` answer: same rule, a missing field is enabled. */
export const switchesOf = (res: ServiceSwitchesRes | null | undefined): ServiceStatus => ({
  depositsEnabled: res?.depositsEnabled !== false,
  newBookingsEnabled: res?.newBookingsEnabled !== false,
});

/**
 * Staff may still buy a booking FOR another customer while new bookings are paused (zinc keeps that open so
 * staff can help): an admin, with a target user that is not themselves.
 */
export const staffBuysForOther = (
  admin: boolean,
  viewerId: string | null | undefined,
  userId: string | null | undefined,
): boolean => admin && !!userId && userId !== viewerId;

export const newBookingsEnabledOf = (
  res: Pick<BookingAvailabilityRes, 'newBookingsEnabled'> | null | undefined,
): boolean => res?.newBookingsEnabled !== false;

export const serviceStatus = writable<ServiceStatus>({ ...OPEN });

/** The problem codes zinc answers when a switch is off (the last path segment of the problem `type`). */
export const DEPOSITS_DISABLED = 'deposits_disabled';
export const BOOKINGS_DISABLED = 'bookings_disabled';

// bumped whenever a screen learns a switch state first-hand (a refusal, a limits read): a status read that
// STARTED before that must not overwrite it with an older answer
const gen = { depositsEnabled: 0, newBookingsEnabled: 0 };

/** Take a deposit-limits answer into the shared status (TopUpSheet reads the same endpoint). */
export function applyLimits(limits: Pick<PaymentLimitsRes, 'depositsEnabled'> | null | undefined): void {
  gen.depositsEnabled++;
  serviceStatus.update(s => ({ ...s, depositsEnabled: depositsEnabledOf(limits) }));
}

/** A create answered `deposits_disabled` / `bookings_disabled`: the status was stale, close it now. */
export function applyRefusal(code: string | null | undefined): void {
  if (code === DEPOSITS_DISABLED) {
    gen.depositsEnabled++;
    serviceStatus.update(s => ({ ...s, depositsEnabled: false }));
  }
  if (code === BOOKINGS_DISABLED) {
    gen.newBookingsEnabled++;
    serviceStatus.update(s => ({ ...s, newBookingsEnabled: false }));
  }
}

/** How long a status read is reused (a pause shows on screens within this, plus zinc's own short cache).
 *  The age counts from the START of a read, so a timer that ticks every TTL really reads every TTL. */
export const TTL_MS = 10_000;
let fetchedAt = 0;
let inFlight: Promise<ServiceStatus> | null = null;

/** Forget the cache (tests, sign-out). */
export function resetServiceStatus(): void {
  fetchedAt = 0;
  inFlight = null;
  serviceStatus.set({ ...OPEN });
}

type StatusApi = Pick<Api, 'vServiceSwitchesList' | 'vPaymentLimitsList' | 'vBookingAvailabilityList'>;

/** A read that has not answered after this long is given up, so it cannot block every later read. */
export const READ_LIMIT_MS = 8_000;

async function limited<T>(read: (signal: AbortSignal) => Promise<T>): Promise<T> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const gaveUp = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      controller.abort();
      reject(new Error('status read timed out'));
    }, READ_LIMIT_MS);
  });
  try {
    return await Promise.race([read(controller.signal), gaveUp]);
  } finally {
    clearTimeout(timer);
  }
}

type Fresh = { kind: 'ok'; value: ServiceSwitchesRes } | { kind: 'missing' } | { kind: 'failed' };

/** GET Service/switches (anonymous). Only a 404 means "this zinc has no such route". */
async function readFresh(api: StatusApi): Promise<Fresh> {
  try {
    const r = await limited(signal => api.vServiceSwitchesList('1.0', { signal }));
    if (r.ok) return r.data == null ? { kind: 'failed' } : { kind: 'ok', value: r.data };
    return r.status === 404 ? { kind: 'missing' } : { kind: 'failed' };
  } catch (e) {
    return (e as { status?: number } | null)?.status === 404 ? { kind: 'missing' } : { kind: 'failed' };
  }
}

/**
 * One read of the two switches. `undefined` = that value could not be read (keep what we knew).
 * Service/switches first. Only when this zinc has no such route (404) are the two older reads used, and only
 * with a usable sign-in: they are signed-in calls, and a call with an expired token would send the customer
 * to the sign-in page from a background timer.
 */
async function readSwitches(
  api: StatusApi,
  canReadSecure: () => boolean,
): Promise<{ depositsEnabled?: boolean; newBookingsEnabled?: boolean }> {
  const fresh = await readFresh(api);
  if (fresh.kind === 'ok') return switchesOf(fresh.value);
  if (fresh.kind === 'failed' || !canReadSecure()) return {};
  const [limits, availability] = await Promise.all([
    toResult(() => limited(signal => api.vPaymentLimitsList('1.0', { signal })), 'limits').match({
      ok: l => l,
      err: () => undefined,
    }),
    toResult(() => limited(signal => api.vBookingAvailabilityList('1.0', { signal })), 'availability').match({
      ok: a => a,
      err: () => undefined,
    }),
  ]);
  return {
    depositsEnabled: limits === undefined ? undefined : depositsEnabledOf(limits),
    newBookingsEnabled: availability === undefined ? undefined : newBookingsEnabledOf(availability),
  };
}

/**
 * Read both switches (cached for 10 s, one request in flight at a time) and publish them.
 * Never throws: each failed read leaves that switch as it was (enabled until zinc says otherwise).
 */
export function refreshServiceStatus(
  api: StatusApi,
  now: () => number = Date.now,
  canReadSecure: () => boolean = () => true,
): Promise<ServiceStatus> {
  if (inFlight) return inFlight;
  if (fetchedAt !== 0 && now() - fetchedAt < TTL_MS) return Promise.resolve(get(serviceStatus));
  inFlight = (async () => {
    const started = { ...gen };
    const startedAt = now();
    const read = await readSwitches(api, canReadSecure);
    const current = get(serviceStatus);
    // a failed read (undefined) keeps what we knew; a field a screen learned first-hand since this
    // read started (a refusal, a limits read) also wins over this older answer; otherwise the answer decides
    const status: ServiceStatus = {
      depositsEnabled:
        read.depositsEnabled === undefined || gen.depositsEnabled !== started.depositsEnabled
          ? current.depositsEnabled
          : read.depositsEnabled,
      newBookingsEnabled:
        read.newBookingsEnabled === undefined || gen.newBookingsEnabled !== started.newBookingsEnabled
          ? current.newBookingsEnabled
          : read.newBookingsEnabled,
    };
    serviceStatus.set(status);
    fetchedAt = startedAt;
    return status;
  })().finally(() => {
    inFlight = null;
  });
  return inFlight;
}
