import { isOwner } from '$lib/roles/roles';
import { NewApi } from '../../../store';
import { toResult } from '$lib/utility';
import { loadError } from '$lib/i18n';
import {
  runIntentSearch,
  type IntentSearchDeps,
  type SearchResult,
} from '$lib/components/entities/Payments/intent-search';
import type { PageLoad } from './$types';

// The id lives in the URL (?ref=int_...) so a link can be shared. READ ONLY: never the DELETE-by-reference route.
export const load = (async ({
  parent,
  url,
  fetch,
}): Promise<{ ref: string; isOwner: boolean; result: SearchResult }> => {
  const { session, locale } = await parent();
  const api = NewApi({ data: { session }, fetch });
  const msg = await loadError(locale, 'errors.load.payments');
  const deps: IntentSearchDeps = {
    byReference: ref => toResult(() => api.vPaymentReferenceDetail(encodeURIComponent(ref), '1'), msg).serial(),
    search: (ref, limit) => toResult(() => api.vPaymentDetail('1', { Reference: ref, Limit: limit }), msg).serial(),
    user: async id => {
      const r = await toResult(() => api.vUserDetail2(encodeURIComponent(id), '1'), msg).serial();
      return r[0] === 'ok' ? ['ok', r[1]?.principal ?? null] : r;
    },
  };
  const ref = url.searchParams.get('ref') ?? '';
  return { ref, isOwner: isOwner(session), result: await runIntentSearch(ref, deps) };
}) satisfies PageLoad;
