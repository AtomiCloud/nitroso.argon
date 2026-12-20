import type { Api } from '$lib/api/core/Api';

export const failureReasons = ['RiskBlocked', 'BankDeclined', 'AuthenticationFailed', 'Cancelled', 'Unknown'] as const;
export type FailureReason = (typeof failureReasons)[number];
export type DepositFailure = { reason: FailureReason; nothingCharged: boolean };
export const unknownFailure: DepositFailure = { reason: 'Unknown', nothingCharged: false };

/** Uses the authenticated client; an older zinc, denied lookup or provider outage stays generic. */
export async function loadDepositFailure(api: Api, id: string, signal: AbortSignal): Promise<DepositFailure> {
  if (!/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(id)) return unknownFailure;
  try {
    const response = await api.request<unknown>({
      path: `/api/v1.0/Payment/id/${encodeURIComponent(id)}/failure`,
      method: 'GET',
      secure: true,
      format: 'json',
      signal,
    });
    const result = response.data;
    if (typeof result !== 'object' || result === null) return unknownFailure;
    const row = result as Record<string, unknown>;
    // Validate the wire shape: never display raw provider text, even from an unexpected server.
    if (!failureReasons.includes(row.reason as FailureReason) || typeof row.nothingCharged !== 'boolean')
      return unknownFailure;
    return { reason: row.reason as FailureReason, nothingCharged: row.nothingCharged };
  } catch {
    return unknownFailure;
  }
}
