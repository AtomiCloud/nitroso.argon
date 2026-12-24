import type { ProblemDetails } from '../../errors/problem_details';
import type { TransactionPrincipalRes } from '$lib/api/core/data-contracts';
import { NewApi } from '../../store';
import { toResult } from '$lib/utility';
import { loadError } from '$lib/i18n';
import { TYPED_FILTERS, typedFilter } from '$lib/typed-filters';
import type { PageLoad } from './$types';
import { TRANSACTION_PAGE_SIZE, transactionPage } from './pagination';

export const load = (async ({
  parent,
  url,
  fetch,
  depends,
}): Promise<{
  result: ['err', ProblemDetails] | ['ok', TransactionPrincipalRes[]];
  pageNumber: number;
  hasMore: boolean;
}> => {
  depends(TYPED_FILTERS);
  const { session, locale } = await parent();

  const api = NewApi({ data: { session }, fetch });

  const search = typedFilter('transaction');
  const userId = url.searchParams.get('userId') ?? '';
  const after = url.searchParams.get('after') ?? '';
  const before = url.searchParams.get('before') ?? '';
  const transactionType = url.searchParams.get('transactionType') ?? '';
  const pageNumber = transactionPage(url.searchParams.get('page'));

  const r = await toResult(
    () =>
      api.vTransactionDetail('1', {
        userId,
        Search: search,
        After: after,
        Before: before,
        TransactionType: transactionType,
        Limit: TRANSACTION_PAGE_SIZE + 1,
        Skip: (pageNumber - 1) * TRANSACTION_PAGE_SIZE,
      }),
    await loadError(locale, 'errors.load.transactions'),
  ).serial();
  return {
    result: r[0] === 'ok' ? ['ok', r[1].slice(0, TRANSACTION_PAGE_SIZE)] : r,
    pageNumber,
    hasMore: r[0] === 'ok' && r[1].length > TRANSACTION_PAGE_SIZE,
  };
}) satisfies PageLoad;
