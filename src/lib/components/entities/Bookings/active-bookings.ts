import type { BookingPrincipalRes } from '$lib/api/core/data-contracts';
import { mergeStatusRows } from '../Withdrawals/withdrawal-list';

// zinc Domain/Booking/Service.cs: Recovering/ManualIntervention are status-only
// transitions; reserves are collected/released only by settlement. Completed is
// normally settled (the admin-only CompleteNoCollect exception needs manual reconciliation).
export const ACTIVE_BOOKING_STATUSES = ['Pending', 'Buying', 'Recovering', 'RequireManualIntervention'] as const;
export const ACTIVE_BOOKING_FETCH_SIZE = 100;
// A booking in one of these states gave the seat (or the money) back, so the
// same passenger may be booked on the same train again.
const ENDED_BOOKING_STATUSES = ['Cancelled', 'Refunded', 'Terminated', 'Duplicate'];

/** The bookings that still stand: queued, being bought, or bought. */
export function standingBookings(rows: BookingPrincipalRes[]): BookingPrincipalRes[] {
  return rows.filter(row => !ENDED_BOOKING_STATUSES.includes(row.status ?? ''));
}

/** The standing booking of this passport, among the bookings of one train. */
export function bookingFor(rows: BookingPrincipalRes[], passportNumber: string): BookingPrincipalRes | undefined {
  const same = (passport?: string | null) => (passport ?? '').trim().toUpperCase();
  const wanted = same(passportNumber);
  if (wanted === '') return undefined;
  return standingBookings(rows).find(row => same(row.passenger?.passportNumber) === wanted);
}

export const ACTIVE_BOOKING_LIMIT = 5000;
export const BOOKING_PAGE_SIZE = 20;

function travelTime(row: BookingPrincipalRes): number {
  const date = /^(\d{2})-(\d{2})-(\d{4})$/.exec(row.date ?? '');
  const time = /^(\d{2}):(\d{2})(?::(\d{2}))?$/.exec(row.time ?? '');
  return date && time ? Date.UTC(+date[3], +date[2] - 1, +date[1], +time[1], +time[2], +(time[3] ?? 0)) : Infinity;
}

/** Deduplicate cross-status observations, then put the soonest trip first. */
export function mergeActiveBookings(rows: BookingPrincipalRes[]): BookingPrincipalRes[] {
  return mergeStatusRows(rows, (a, b) => travelTime(a) - travelTime(b) || a.id.localeCompare(b.id));
}
