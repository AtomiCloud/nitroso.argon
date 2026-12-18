import type { PageLoad } from './$types';
import { toResult } from '$lib/utility';
import { loadError } from '$lib/i18n';
import type { ProblemDetails } from '../../../../errors/problem_details';
import { NewApi } from '../../../../store';
import type { AdminWalletPiecesRes } from '$lib/api/core/data-contracts';

/** Admin-only: the per-user piece ledger (zinc enforces the role; others get a 403 problem). */
export const load = (async ({
  params,
  parent,
  fetch,
  url,
}): Promise<{
  result: ['err', ProblemDetails] | ['ok', AdminWalletPiecesRes];
}> => {
  const data = await parent();
  const api = NewApi({ data, fetch });
  const skip = Number(url.searchParams.get('skip') ?? '0');
  const r = await toResult(
    () =>
      api.vAdminWalletPiecesDetail(params.wallet_id, '1', {
        skip: Number.isInteger(skip) && skip >= 0 ? skip : 0,
        limit: 100,
      }),
    await loadError(data.locale, 'errors.load.wallet'),
  ).serial();
  return { result: r };
}) satisfies PageLoad;
