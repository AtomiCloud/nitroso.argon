import type { ProblemDetails } from '../../errors/problem_details';
import type { BookingPrincipalRes } from '$lib/api/core/data-contracts';
import { NewApi } from '../../store';
import { toResult } from '$lib/utility';
import { loadError } from '$lib/i18n';
import {
  ACTIVE_BOOKING_STATUSES,
  ACTIVE_BOOKING_FETCH_SIZE,
  ACTIVE_BOOKING_LIMIT,
  BOOKING_PAGE_SIZE,
  mergeActiveBookings,
} from '$lib/components/entities/Bookings/active-bookings';
import { TYPED_FILTERS, typedFilter } from '$lib/typed-filters';
import type { PageLoad } from './$types';

const PAGE_SIZE = BOOKING_PAGE_SIZE;

export const load = (async ({
  parent,
  url,
  fetch,
  depends,
}): Promise<{
  result: ['err', ProblemDetails] | ['ok', BookingPrincipalRes[]];
  page: number;
  sortBy: string;
  hasMore: boolean;
  activeTotal: number | null;
}> => {
  depends(TYPED_FILTERS);
  const { session, locale } = await parent();

  const api = NewApi({ data: { session }, fetch });

  const userId = url.searchParams.get('userId') ?? '';

  const date = url.searchParams.get('date') ?? '';
  const direction = url.searchParams.get('direction') ?? '';
  const status = url.searchParams.get('status') ?? '';
  const time = url.searchParams.get('time') ?? '';
  const active = url.searchParams.get('active') === 'true';
  const sortBy = active ? 'Timing' : (url.searchParams.get('sortBy') ?? '');
  const passengerName = typedFilter('passengerName');
  const passportNumber = typedFilter('passportNumber');

  const rawPage = parseInt(url.searchParams.get('page') ?? '1', 10);
  const page = Number.isFinite(rawPage) && rawPage > 0 ? rawPage : 1;

  if (active) {
    const all: BookingPrincipalRes[] = [];
    const error = await loadError(locale, 'errors.load.bookings');
    for (const Status of ACTIVE_BOOKING_STATUSES) {
      for (let skip = 0; skip < ACTIVE_BOOKING_LIMIT; skip += ACTIVE_BOOKING_FETCH_SIZE) {
        const chunk = await toResult(
          () =>
            api.vBookingDetail('1', {
              UserId: userId,
              Date: date,
              Direction: direction,
              Status,
              Time: time,
              PassengerName: passengerName,
              PassportNumber: passportNumber,
              SortBy: 'Timing',
              Limit: ACTIVE_BOOKING_FETCH_SIZE,
              Skip: skip,
            }),
          error,
        ).serial();
        if (chunk[0] === 'err') return { result: chunk, page, sortBy, hasMore: false, activeTotal: null };
        all.push(...chunk[1]);
        if (chunk[1].length < ACTIVE_BOOKING_FETCH_SIZE) break;
      }
    }
    const merged = mergeActiveBookings(all).slice(0, ACTIVE_BOOKING_LIMIT);
    const start = (page - 1) * PAGE_SIZE;
    return {
      result: ['ok', merged.slice(start, start + PAGE_SIZE)],
      page,
      sortBy,
      hasMore: start + PAGE_SIZE < merged.length,
      activeTotal: merged.length,
    };
  }

  const r = await toResult(
    () =>
      api.vBookingDetail('1', {
        UserId: userId,
        Date: date,
        Direction: direction,
        Status: status,
        Time: time,
        PassengerName: passengerName,
        PassportNumber: passportNumber,
        ...(sortBy === '' ? {} : { SortBy: sortBy }),
        Limit: PAGE_SIZE,
        Skip: (page - 1) * PAGE_SIZE,
      }),
    await loadError(locale, 'errors.load.bookings'),
  ).serial();

  // A full page suggests more results after this one; a short page is the end.
  const hasMore = r[0] === 'ok' && r[1].length === PAGE_SIZE;
  return {
    result: r,
    page,
    sortBy,
    hasMore,
    activeTotal: null,
  };
}) satisfies PageLoad;
