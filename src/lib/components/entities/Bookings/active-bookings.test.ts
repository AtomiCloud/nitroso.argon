import { describe, expect, it } from 'vitest';
import type { BookingPrincipalRes } from '$lib/api/core/data-contracts';
import { bookingFor } from './active-bookings';

const row = (status: string, passportNumber = 'X0000000') =>
  ({ id: status, status, passenger: { passportNumber } }) as BookingPrincipalRes;

describe('bookingFor', () => {
  it.each(['Pending', 'Buying', 'Completed', 'Recovering', 'RequireManualIntervention'])(
    'finds a %s booking of the same passport',
    status => {
      expect(bookingFor([row(status)], ' x0000000 ')?.id).toBe(status);
    },
  );
  it.each(['Cancelled', 'Refunded', 'Terminated', 'Duplicate'])('ignores a %s booking', status => {
    expect(bookingFor([row(status)], 'X0000000')).toBeUndefined();
  });
  it('ignores other passengers and an empty form', () => {
    expect(bookingFor([row('Pending')], 'X1111111')).toBeUndefined();
    expect(bookingFor([row('Pending', '')], '')).toBeUndefined();
  });
});
