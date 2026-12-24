import type { ProblemDetails } from '../../errors/problem_details';
import type { AdminWithdrawalListRes, WithdrawalPrincipalRes } from '$lib/api/core/data-contracts';
import { NewApi } from '../../store';
import { toDetail, toResult } from '$lib/utility';
import { LocalStringError } from '../../errors/v1/local_string_error';
import { loadError } from '$lib/i18n';
import {
  mergeWithdrawals,
  WITHDRAWAL_FETCH_LIMIT,
  WITHDRAWAL_FETCH_PAGE,
} from '$lib/components/entities/Withdrawals/withdrawal-list';
import { withdrawalFiltersFromUrl } from '$lib/components/entities/Withdrawals/withdrawal-export';
import { OPEN_WITHDRAWAL_STATUSES } from '$lib/components/entities/Wallets/wallet-home';
import { adminListQuery, parseAdminList } from '$lib/components/entities/Withdrawals/admin-list';
import { TYPED_FILTERS, typedFilter } from '$lib/typed-filters';
import type { PageLoad } from './$types';

export const load = (async ({
  parent,
  url,
  fetch,
  depends,
}): Promise<{
  result: ['err', ProblemDetails] | ['ok', WithdrawalPrincipalRes[]];
  /** admins: the page the one-call list returned (rows with customer, legs, deadline); `result` is then [ok, []] */
  admin?: ['err', ProblemDetails] | ['ok', AdminWithdrawalListRes];
}> => {
  const { session, locale } = await parent();

  const api = NewApi({ data: { session }, fetch });

  // Admins read ONE page from zinc's one-call list (the customer, the money, every leg and the card deadline are joined
  // in a single query there): the first paint already has every row, with no per-row reads. The page, the filters and the
  // search are all server-side, so this load reads `page` and the typed search (unlike the customer view below).
  const roles: string[] = (session as { roles?: string[] } | null | undefined)?.roles ?? [];
  if (roles.includes('admin')) {
    depends(TYPED_FILTERS);
    const failed = await loadError(locale, 'errors.load.withdrawals');
    const res = await toResult(
      () => api.vAdminWithdrawalsListDetail('1', adminListQuery(url, typedFilter('withdrawal'))),
      failed,
    ).serial();
    if (res[0] === 'err') return { result: ['ok', []], admin: res };
    const page = parseAdminList(res[1]);
    if (!page)
      return {
        result: ['ok', []],
        admin: ['err', toDetail(new LocalStringError(failed, 'The withdrawals list answer was not understood'))],
      };
    return { result: ['ok', []], admin: ['ok', page] };
  }

  // Shared with the CSV export button so the download can never cover a
  // different set of rows than the table above it. The keys are already the
  // zinc casing the query below wants, so they spread straight in.
  const filters = withdrawalFiltersFromUrl(url);

  // Pull a generous slice of rows so the client can paginate (20/page)
  // and free-text-search by row-local fields (uuid / PayNow / confirmation
  // / amount). The list endpoint has no username/email/confirmation-id
  // filter, and zinc caps Limit at 100 per call — so assemble the history
  // through Limit/Skip chunks until a short page (bounded by the cap).
  const err = await loadError(locale, 'errors.load.withdrawals');
  const inProgress = url.searchParams.get('inProgress') === 'true';
  const statuses = inProgress ? OPEN_WITHDRAWAL_STATUSES : [filters.Status];
  const all: WithdrawalPrincipalRes[] = [];
  let r: ['err', ProblemDetails] | ['ok', WithdrawalPrincipalRes[]] = ['ok', all];
  statusPages: for (const Status of statuses) {
    for (let skip = 0; skip < WITHDRAWAL_FETCH_LIMIT; skip += WITHDRAWAL_FETCH_PAGE) {
      const page = await toResult(
        () =>
          api.vWithdrawalDetail('1', {
            ...filters,
            Status,
            Min: filters.Min.length == 0 ? undefined : parseFloat(filters.Min),
            Max: filters.Max.length == 0 ? undefined : parseFloat(filters.Max),
            Limit: WITHDRAWAL_FETCH_PAGE,
            Skip: skip,
          }),
        err,
      ).serial();
      if (page[0] === 'err') {
        r = page;
        break statusPages;
      }
      all.push(...page[1]);
      if (page[1].length < WITHDRAWAL_FETCH_PAGE) break;
    }
  }
  return {
    result: r[0] === 'ok' && inProgress ? ['ok', mergeWithdrawals(r[1]).slice(0, WITHDRAWAL_FETCH_LIMIT)] : r,
  };
}) satisfies PageLoad;
