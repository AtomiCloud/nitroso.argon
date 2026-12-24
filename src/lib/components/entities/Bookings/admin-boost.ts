import type { BookingQueueRes } from '$lib/api/core/data-contracts';

/**
 * How many bookings a boost overtakes right now. A new boost goes behind the boosts already there and ahead of the
 * whole standard queue, so it passes the standard bookings in front of it. Null when zinc does not say (the booking
 * left the queue, or an older zinc without the split).
 */
export function overtakes(q: BookingQueueRes | null): number | null {
  if (q?.position == null || q.priorityTotal == null) return null;
  return Math.max(0, q.position - 1 - q.priorityTotal);
}
