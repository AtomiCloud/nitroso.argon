import type {
  BookingPrincipalRes,
  CostSummaryRes,
  PassengerPrincipalRes,
  PriorityEligibilityRes,
} from '$lib/api/core/data-contracts';
import { ACTIVE_BOOKING_FETCH_SIZE } from '$lib/components/entities/Bookings/active-bookings';
import { toResult } from '$lib/utility';
import { loadError } from '$lib/i18n';
import type { PageLoad } from './$types';
import type { ProblemDetails } from '../../../errors/problem_details';
import { NewApi } from '../../../store';
import { Res } from '$lib/core/result';
import { LIVE_PRICING_DEPENDENCY } from '$lib/api/cost';
import { filterTimesAtOrAfterBookingCutoff } from '$lib/time/singapore';
import { redirect } from '@sveltejs/kit';

export const load = (async ({
  parent,
  url,
  fetch,
  depends,
}): Promise<{
  result: ['err', ProblemDetails[]] | ['ok', [PassengerPrincipalRes[], CostSummaryRes]];
  eligibility: PriorityEligibilityRes;
  booked: BookingPrincipalRes[];
}> => {
  depends(LIVE_PRICING_DEPENDENCY);
  const { session, user, locale } = await parent();

  const date = url.searchParams.get('date') ?? '';
  const time = url.searchParams.get('time') ?? '';
  const direction = url.searchParams.get('direction') ?? '';
  if (date && time && !filterTimesAtOrAfterBookingCutoff(date, [time], new Date()).includes(time)) {
    const scheduleQuery = new URLSearchParams({ date, direction: direction || 'WToJ' });
    throw redirect(302, `/schedules?${scheduleQuery}`);
  }

  const api = NewApi({ data: { session }, fetch });

  // Only real trains: the time must be in this direction's timetable. A stale
  // or hand-edited link (e.g. a WToJ-only time with direction=JToW) goes back
  // to the schedule instead of offering a booking for a train that does not
  // run. zinc enforces the same rule (plus the day's exclusions) at purchase;
  // if the timetable read fails we let zinc decide rather than block.
  if (date && time && direction) {
    const timetable = await api
      .vTimingDetail(direction, '1')
      .then(r => r.data.principal?.timings ?? null)
      .catch(() => null);
    if (timetable != null && timetable.length > 0 && !timetable.includes(time)) {
      throw redirect(302, `/schedules?${new URLSearchParams({ date, direction })}`);
    }
  }

  // The buyer's own bookings on this train, so a passenger who already has one
  // is not booked twice. A read that fails must not block the purchase.
  const buyer = url.searchParams.get('userId') || user?.principal.id;
  const booked: Promise<BookingPrincipalRes[]> =
    buyer && date && time && direction
      ? api
          .vBookingDetail('1', {
            UserId: buyer,
            Date: date,
            Time: time,
            Direction: direction,
            SortBy: 'BuyTime',
            Limit: ACTIVE_BOOKING_FETCH_SIZE,
          })
          .then(r => r.data ?? [])
          .catch(() => [])
      : Promise.resolve([]);

  const userId = session.roles?.includes('admin') ? undefined : (user?.principal.id ?? '');

  const passengers = await toResult(
    () =>
      api.vPassengerDetail('1', {
        UserId: userId,
      }),
    await loadError(locale, 'errors.load.passengers'),
  );

  // Priced for THIS booking spec (date/time/direction), so the shown price
  // always matches what zinc will charge once cost policies exist.
  const cost = toResult(
    () =>
      api.vCostSummaryDetail('1', {
        Date: date,
        Time: time,
        Direction: direction,
      }),
    await loadError(locale, 'errors.load.cost'),
  );

  // The priority opt-in is a bonus — if the eligibility read fails, the
  // purchase flow must still work, so degrade to "not eligible". The slot
  // being bought rides along (same zinc formats the cost summary sends) so
  // hour-bounded policies and the slot cap apply to THIS timeslot; an older
  // zinc simply ignores the extra params.
  const eligibility = await toResult(
    () =>
      api.vBookingPriorityEligibilityDetail(
        '1',
        date && time && direction ? { Direction: direction, Date: date, Time: time } : undefined,
      ),
    await loadError(locale, 'errors.load.priority'),
  ).match({
    ok: (e: PriorityEligibilityRes) => e,
    err: (e): PriorityEligibilityRes => {
      console.error(e);
      return { eligible: false, fee: 0 };
    },
  });

  const result = await Res.all(passengers, cost).serial();

  return {
    result,
    eligibility,
    booked: await booked,
  };
}) satisfies PageLoad;
