import type { ProblemLike } from './problem';
import { retryAfterOf } from '$lib/utility';

/** Outcome of one API call, with the REAL http status (never the problem body's own `status`). */
export type PiecesCall<T> = { kind: 'ok'; data: T; status: number } | { kind: 'problem'; problem: ProblemLike };

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/**
 * Run a call on the generated client and keep the HTTP status. The client
 * resolves a 2xx response and THROWS a non-2xx one (parsed body on `.error`);
 * anything else thrown (network failure, abort) has no HTTP status and is
 * reported as status 0. Pieces decisions (legacy fallback, definitive refusal,
 * adopting a replacement quote) are made on this status, which the shared
 * `toResult` adapter does not preserve.
 */
export async function callPieces<T>(
  call: () => Promise<{ data: T; status?: number }>,
  localDetail: string,
): Promise<PiecesCall<T>> {
  try {
    const res = await call();
    return { kind: 'ok', data: res.data, status: typeof res.status === 'number' ? res.status : 200 };
  } catch (e) {
    if (isObject(e) && typeof e.status === 'number' && 'error' in e) {
      const body = isObject(e.error) ? e.error : {};
      return {
        kind: 'problem',
        problem: {
          type: typeof body.type === 'string' ? body.type : null,
          detail:
            typeof body.detail === 'string' ? body.detail : typeof body.title === 'string' ? body.title : localDetail,
          data: body.data,
          status: e.status,
          retryAfter: retryAfterOf(e as { headers?: { get?: (name: string) => string | null } }),
        },
      };
    }
    return { kind: 'problem', problem: { type: null, detail: localDetail, status: 0 } };
  }
}
