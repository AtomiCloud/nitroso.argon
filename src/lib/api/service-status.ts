/**
 * BunnyBooker wind-down kill switches, as the browser sees them.
 *
 * zinc has two config switches (both default on, so nothing changes until they are set):
 *   - Payment:DepositsEnabled     -> GET Payment/limits    `depositsEnabled`
 *   - Booking:NewBookingsEnabled  -> GET Booking/availability `newBookingsEnabled`
 * When off, zinc refuses a NEW top-up (409 `deposits_disabled`) / NEW booking (409 `bookings_disabled`).
 * Viewing, cancelling and withdrawing stay open, so only the entry points that START a top-up or a
 * booking read this.
 *
 * A missing field (an older zinc) means ENABLED, and so does a failed read: the screen must never
 * lock a customer out because a status read hiccuped (zinc enforces the real rule on every request).
 * The status is shared and cached for a minute, so every page can ask without hammering the API.
 */
import { get, writable } from 'svelte/store';
import type { Api } from '$lib/api/core/Api';
import type { BookingAvailabilityRes, PaymentLimitsRes } from '$lib/api/core/data-contracts';
import { toResult } from '$lib/utility';

export interface ServiceStatus {
  depositsEnabled: boolean;
  newBookingsEnabled: boolean;
}

export const OPEN: ServiceStatus = { depositsEnabled: true, newBookingsEnabled: true };

/** Only an explicit `false` closes a switch: a missing / null / malformed field is "enabled". */
export const depositsEnabledOf = (limits: Pick<PaymentLimitsRes, 'depositsEnabled'> | null | undefined): boolean =>
  limits?.depositsEnabled !== false;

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

const TTL_MS = 60_000;
let fetchedAt = 0;
let inFlight: Promise<ServiceStatus> | null = null;

/** Forget the cache (tests, sign-out). */
export function resetServiceStatus(): void {
  fetchedAt = 0;
  inFlight = null;
  serviceStatus.set({ ...OPEN });
}

/**
 * Read both switches (cached for a minute, one request in flight at a time) and publish them.
 * Never throws: each failed read leaves that switch as it was (enabled until zinc says otherwise).
 */
export function refreshServiceStatus(
  api: Pick<Api, 'vPaymentLimitsList' | 'vBookingAvailabilityList'>,
  now: () => number = Date.now,
): Promise<ServiceStatus> {
  if (inFlight) return inFlight;
  if (fetchedAt !== 0 && now() - fetchedAt < TTL_MS) return Promise.resolve(get(serviceStatus));
  inFlight = (async () => {
    const started = { ...gen };
    const [limits, availability] = await Promise.all([
      toResult(() => api.vPaymentLimitsList('1.0'), 'limits').match({ ok: l => l, err: () => undefined }),
      toResult(() => api.vBookingAvailabilityList('1.0'), 'availability').match({ ok: a => a, err: () => undefined }),
    ]);
    const current = get(serviceStatus);
    // a failed read (undefined) keeps what we knew; a field a screen learned first-hand since this
    // read started (a refusal, a limits read) also wins over this older answer; otherwise the answer decides
    const status: ServiceStatus = {
      depositsEnabled:
        limits === undefined || gen.depositsEnabled !== started.depositsEnabled
          ? current.depositsEnabled
          : depositsEnabledOf(limits),
      newBookingsEnabled:
        availability === undefined || gen.newBookingsEnabled !== started.newBookingsEnabled
          ? current.newBookingsEnabled
          : newBookingsEnabledOf(availability),
    };
    serviceStatus.set(status);
    fetchedAt = now();
    return status;
  })().finally(() => {
    inFlight = null;
  });
  return inFlight;
}
