import type { ApiConfig } from '$lib/api/core/http-client';
import { Api } from '$lib/api/core/Api';
import type { Writable } from 'svelte/store';
import { derived, get, writable } from 'svelte/store';
import { config } from './config/shared';
import { page } from '$app/stores';
import type { Session } from '@auth/core/types';
import { expired } from '$lib/utility';
import { signIn } from '@auth/sveltekit/client';
import type { ProblemDetails } from './errors/problem_details';
import { devPiecesMockFetch } from '$lib/api/pieces-mock/dev';

export const problem: Writable<ProblemDetails | null> = writable(null);

export const loading: Writable<boolean> = writable(false);

export const showProblem = derived(problem, $problem => $problem != null);
export const showLoading = derived([loading, showProblem], ([$loading, $showProblem]) => $loading && !$showProblem);

export const showContent = derived(
  [showProblem, showLoading],
  ([$showProblem, $showLoading]) => !$showProblem && !$showLoading,
);

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function NewApi({ data, fetch }: { data?: any; fetch?: any }): Api {
  const c = {
    baseUrl: `${config.api.scheme}://${config.api.domain}`,
    securityWorker: async () => {
      const s = data?.session;
      if (s && s?.access_token != null && !expired(s.access_token, new Date())) {
        return {
          headers: {
            Authorization: `Bearer ${s.access_token}`,
          },
        };
      }
      return {};
    },
  } as ApiConfig;
  // dev-only fake of the pieces endpoints (VITE_PIECES_MOCK); undefined in production builds
  const mocked = devPiecesMockFetch(fetch);
  if (mocked) {
    c.customFetch = mocked;
  } else if (fetch != null) {
    c.customFetch = fetch;
  }
  return new Api(c);
}

function mockApiConfig(): Pick<ApiConfig, 'customFetch'> {
  const mocked = devPiecesMockFetch();
  return mocked ? { customFetch: mocked } : {};
}

export const api = writable(
  new Api({
    baseUrl: `${config.api.scheme}://${config.api.domain}`,
    // spread, never `customFetch: undefined` (Object.assign would wipe the default fetch)
    ...mockApiConfig(),
    securityWorker: async () => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const s = get(page).data.session as Session | any;
      if (s != null && (s.access_token == null || expired(s.access_token, new Date()))) {
        await signIn('descope');
      }
      if (s && s?.access_token != null && !expired(s.access_token, new Date())) {
        return {
          headers: {
            Authorization: `Bearer ${s.access_token}`,
          },
        };
      }
      return {};
    },
  }),
);
