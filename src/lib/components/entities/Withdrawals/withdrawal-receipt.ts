import { filenameFromContentDisposition } from './withdrawal-export';

function isProblemDetails(value: unknown): value is { detail?: unknown } {
  return typeof value === 'object' && value !== null && 'status' in value && 'title' in value;
}

/**
 * Download the PDF receipt of ONE final withdrawal (zinc: GET api/v1/Withdrawal/{id}/receipt). It covers every leg
 * (card refunds with their ARN, PayNow payouts, money that went back to the wallet) and is rendered on demand, so it
 * is fetched fresh each time. The generated client is typed for JSON, so, like the CSV export, this route is
 * fetched by hand with the same bearer; the owner of the withdrawal or staff get the file, anyone else a 404.
 */

export interface WithdrawalReceiptMessages {
  /** 404: not yours / not found */
  unavailable: string;
  /** 409: the withdrawal is not final yet, or there is nothing to receipt */
  notFinal: string;
  failed: string;
}

export type WithdrawalReceiptResult =
  | { ok: true }
  | { ok: false; reauth: true }
  | { ok: false; reauth?: false; message: string };

export interface WithdrawalReceiptRequest {
  baseUrl: string;
  withdrawalId: string;
  accessToken: string;
  messages: WithdrawalReceiptMessages;
  fetch: (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;
  download: (blob: Blob, name: string) => void;
}

export function buildReceiptUrl(baseUrl: string, withdrawalId: string): string {
  return `${baseUrl.replace(/\/+$/, '')}/api/v1.0/Withdrawal/${encodeURIComponent(withdrawalId)}/receipt`;
}

/** Used when zinc's Content-Disposition is not readable (cross-origin without an exposed header). */
export function fallbackReceiptFilename(withdrawalId: string): string {
  const safe = withdrawalId.replace(/[^A-Za-z0-9-]/g, '');
  return safe === '' ? 'withdrawal-receipt.pdf' : `withdrawal-receipt-${safe}.pdf`;
}

/** zinc's problem body carries its stable code under `data` (BaseController.Error wraps the problem object). */
function problemCode(body: unknown): string | null {
  if (typeof body !== 'object' || body === null) return null;
  const data = (body as { data?: unknown }).data;
  if (typeof data !== 'object' || data === null) return null;
  const code = (data as { code?: unknown }).code;
  return typeof code === 'string' ? code : null;
}

export async function receiptErrorMessage(res: Response, messages: WithdrawalReceiptMessages): Promise<string> {
  if (res.status === 404 || res.status === 403) return messages.unavailable;
  try {
    const body = await res.json();
    if (res.status === 409) {
      // receipt_not_available = a FINISHED withdrawal with nothing to receipt: waiting would never help
      return problemCode(body) === 'receipt_not_available' ? messages.unavailable : messages.notFinal;
    }
    if (isProblemDetails(body) && typeof body.detail === 'string' && body.detail !== '') return body.detail;
  } catch {
    // an empty or non-JSON body: the generic localized message below
    if (res.status === 409) return messages.notFinal;
  }
  return messages.failed;
}

export async function requestWithdrawalReceipt({
  baseUrl,
  withdrawalId,
  accessToken,
  messages,
  fetch,
  download,
}: WithdrawalReceiptRequest): Promise<WithdrawalReceiptResult> {
  const res = await fetch(buildReceiptUrl(baseUrl, withdrawalId), {
    method: 'GET',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      // problem media types too: zinc only writes an error body when the Accept list admits JSON
      Accept: 'application/pdf, application/problem+json, application/json',
    },
  });
  if (res.status === 401) return { ok: false, reauth: true };
  if (!res.ok) return { ok: false, message: await receiptErrorMessage(res, messages) };
  const blob = await res.blob();
  const name =
    filenameFromContentDisposition(res.headers.get('content-disposition')) ?? fallbackReceiptFilename(withdrawalId);
  download(blob, name);
  return { ok: true };
}
