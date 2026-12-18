import type { CreatePiecesWithdrawalReq, WithdrawalPickReq } from '$lib/api/core/data-contracts';
import type { PiecesCall } from './call';
import { parseCreated } from './problem';
import { classifyCreateError, type CreateOutcome } from './quote';

/**
 * Classify the answer to one POST /Withdrawal. Only a body that really is THIS withdrawal
 * counts as created: HTTP 201 (first creation, so still Pending) or 200 (an idempotent replay,
 * which may already be further along), the same quote and the same total. Anything else that
 * is a 2xx is a lost answer, never a success.
 */
export function classifyCreateCall(
  call: PiecesCall<unknown>,
  req: CreatePiecesWithdrawalReq,
  totalGross: number,
  picks: readonly WithdrawalPickReq[],
  localDetail: string,
): CreateOutcome {
  if (call.kind === 'problem') return classifyCreateError(call.problem, picks);
  const expect = {
    quoteHash: req.quoteHash,
    clientRequestId: req.clientRequestId,
    totalGross,
    ...(call.status === 201 ? { status: 'Pending' } : {}),
  };
  const ok = (call.status === 200 || call.status === 201) && parseCreated(call.data, expect) !== null;
  return ok ? { kind: 'created' } : { kind: 'ambiguous', problem: { status: 0, detail: localDetail } };
}
