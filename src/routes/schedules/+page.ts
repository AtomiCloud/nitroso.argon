import type { ProblemDetails } from '../../errors/problem_details';
import type {
  BookingCountRes,
  CostSlotSummaryRes,
  SchedulePrincipalRes,
  TimingRes,
} from '$lib/api/core/data-contracts';
import { NewApi } from '../../store';
import { toResult } from '$lib/utility';
import { loadError } from '$lib/i18n';
import type { PageLoad } from './$types';
import { Res } from '$lib/core/result';
import { toSlotCount, type ReleaseInfo, type Timings } from './typing';
import { detailSchedule, isAwaitingRelease, isDirectionAwaitingRelease, notSoldTimes } from '$lib/release';
import { redirect } from '@sveltejs/kit';
import { filterTimesAtOrAfterBookingCutoff, parseZincDate, singaporeToday, toZincDate } from '$lib/time/singapore';
import { LIVE_PRICING_DEPENDENCY } from '$lib/api/cost';

function getTiming(
  direction: 'JToW' | 'WToJ',
  timings: TimingRes,
  schedule: SchedulePrincipalRes,
  date: string,
  now: Date,
): string[] {
  const excluded: string[] = (direction === 'JToW' ? schedule.jToWExcluded : schedule.wToJExcluded) ?? [];

  const t: string[] = timings.principal.timings ?? [];
  const notSold = notSoldTimes(schedule, direction);
  const included = t.filter(t => !excluded.includes(t) && !notSold.includes(t)) ?? [];
  return filterTimesAtOrAfterBookingCutoff(date, included, now);
}

function stitchTiming(timings: string[], res: BookingCountRes[]): Timings {
  return Object.fromEntries(timings.map(x => [x, toSlotCount(res.find(c => c.time === x))]));
}

export const load = (async ({
  parent,
  url,
  fetch,
  depends,
}): Promise<{
  result: ['err', ProblemDetails[]] | ['ok', Timings];
  slotSummaries: CostSlotSummaryRes[] | null;
  slotPricingFailed: boolean;
  release: ReleaseInfo | null;
}> => {
  depends(LIVE_PRICING_DEPENDENCY);
  const { session, locale } = await parent();

  const api = NewApi({ data: { session }, fetch });

  const now = new Date();
  const t = singaporeToday(now);
  const todayDate = toZincDate(t);
  const date: string = url.searchParams.get('date') ?? '';
  const direction: string = url.searchParams.get('direction') ?? '';

  if (date === '' || direction === '') {
    const dd = date === '' ? todayDate : date;
    const dir = direction === '' ? 'WToJ' : direction;
    throw redirect(302, `/schedules?date=${dd}&direction=${dir}`);
  }

  const n = parseZincDate(date);
  if (n.compare(t) < 0) {
    throw redirect(302, `/schedules?date=${todayDate}&direction=${direction}`);
  }

  const schedule = toResult(() => api.vScheduleDetail(date, '1'), await loadError(locale, 'errors.load.schedule'));

  const timing = toResult(() => api.vTimingDetail(direction, '1'), await loadError(locale, 'errors.load.timing'));

  const counts = toResult(
    () => api.vBookingCountsDetail2(date, direction, '1'),
    await loadError(locale, 'errors.load.counts'),
  );

  const result = await Res.all(schedule, timing, counts)
    .map(([s, t, b]) => stitchTiming(getTiming(direction as 'JToW' | 'WToJ', t, s, date, now), b))
    .serial();

  // Release labelling ("waiting for KTMB release"): the notice covers the whole
  // date/direction, the badge the individual times still shown. Buying stays
  // allowed — pre-orders are the point. Computed from the same schedule row
  // getTiming filtered with; null when a load failed (the page then shows that
  // error instead). The detail endpoint synthesizes an unconfirmed row for
  // unreleased dates, which detailSchedule maps back to "no row".
  let release: ReleaseInfo | null = null;
  if (result[0] === 'ok') {
    const [s, t] = await Promise.all([schedule.serial(), timing.serial()]);
    if (s[0] === 'ok' && t[0] === 'ok') {
      const byDate = detailSchedule(s[1]);
      release = {
        directionAwaiting: isDirectionAwaitingRelease(byDate, date, direction, t[1].principal.timings ?? []),
        awaitingTimes: Object.keys(result[1]).filter(time => isAwaitingRelease(byDate, date, time, direction)),
        notSold: notSoldTimes(s[1], direction),
      };
    }
  }

  // Per-slot ACTUAL prices from the batch endpoint (priced for the caller,
  // per date/time/direction). Never silently fall back to Cost/self: that
  // endpoint has no slot and intentionally cannot apply lead-time/date/time
  // policies or discounts, so presenting it as the slot price is misleading.
  let slotSummaries: CostSlotSummaryRes[] | null = null;
  let slotPricingFailed = false;
  if (result[0] === 'ok') {
    const times = Object.keys(result[1]).slice(0, 100);
    if (times.length === 0) {
      slotSummaries = [];
    } else {
      slotSummaries = await toResult(
        () =>
          api.vCostSummaryBatchDetail('1', {
            Date: date,
            Direction: direction,
            Times: times.join(','),
          }),
        await loadError(locale, 'errors.load.cost'),
      ).match({
        ok: (b: CostSlotSummaryRes[]) => {
          const returned = new Set(b.map(x => x.time).filter((x): x is string => x != null));
          slotPricingFailed = times.some(time => !returned.has(time));
          return b;
        },
        err: (e): CostSlotSummaryRes[] | null => {
          console.error(e);
          slotPricingFailed = true;
          return null;
        },
      });
    }
  }

  return { result, slotSummaries, slotPricingFailed, release };
}) satisfies PageLoad;
