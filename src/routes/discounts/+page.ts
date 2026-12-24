import type { ProblemDetails } from '../../errors/problem_details';
import type { DiscountPrincipalRes } from '$lib/api/core/data-contracts';
import { NewApi } from '../../store';
import { toResult } from '$lib/utility';
import { loadError } from '$lib/i18n';
import { TYPED_FILTERS, typedFilter } from '$lib/typed-filters';
import type { PageLoad } from './$types';

export const load = (async ({
  parent,
  url,
  fetch,
  depends,
}): Promise<{
  result: ['err', ProblemDetails] | ['ok', DiscountPrincipalRes[]];
}> => {
  depends(TYPED_FILTERS);
  const { session, locale } = await parent();

  const api = NewApi({ data: { session }, fetch });

  const search = typedFilter('discount');
  const discountType = url.searchParams.get('discountType') ?? '';
  const matchMode = url.searchParams.get('matchMode') ?? '';
  const disabled = url.searchParams.get('disabled') ?? '';

  const query: any = {
    Search: search,
    DiscountType: discountType,
    MatchMode: matchMode,
  };

  if (disabled) query['Disabled'] = disabled === 'true';

  const r = await toResult(
    () => api.vDiscountDetail('1', query),
    await loadError(locale, 'errors.load.discounts'),
  ).serial();

  return {
    result: r,
  };
}) satisfies PageLoad;
