import type { Problem } from './problem';

interface ProblemDetails {
  type: string;
  title: string;
  detail: string;
  status: number;
  traceId: string;
  data: Problem;
  /** seconds from a 429 response's Retry-After header (client-side only, never part of the API body) */
  retryAfter?: number;
}

export type { ProblemDetails };
