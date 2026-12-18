import type { ProblemDetails } from '../errors/problem_details';

/**
 * The text to show for a failed API call. The server's `detail` when it sent
 * a usable one, otherwise `fallback`. zinc's unhandled 500s use ASP.NET's
 * default problem body, which has no `detail`, so toasting `e.detail` directly
 * showed an empty toast (and `e.detail ?? e.type` showed a raw RFC URL).
 */
export function problemMessage(e: Partial<ProblemDetails> | null | undefined, fallback: string): string {
  const detail = e?.detail;
  return typeof detail === 'string' && detail.trim() !== '' ? detail : fallback;
}

// toResult turns client-side failures (network error, unparseable body) into
// local_* problems; their type URL ends in the local error id
const LOCAL_PROBLEM_TYPE = /\/local_(exception|string|unknown)_error$/;

/**
 * Whether a failed call was the server deliberately rejecting the request: a
 * 4xx from the API with its own message (e.g. "the refundable pool does not
 * cover the amount"). 5xx, network errors, unparseable bodies and problems
 * without a message are not — the caller should show a generic retry message.
 */
export function isServerRejection(e: Partial<ProblemDetails> | null | undefined): boolean {
  if (e == null) return false;
  const status = e.status;
  if (typeof status !== 'number' || status < 400 || status >= 500) return false;
  if (typeof e.type !== 'string' || e.type === 'none' || LOCAL_PROBLEM_TYPE.test(e.type)) return false;
  return typeof e.detail === 'string' && e.detail.trim() !== '';
}
