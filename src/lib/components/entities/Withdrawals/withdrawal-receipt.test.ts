import { describe, expect, it, vi } from 'vitest';
import {
  buildReceiptUrl,
  fallbackReceiptFilename,
  receiptErrorMessage,
  requestWithdrawalReceipt,
  type WithdrawalReceiptMessages,
} from './withdrawal-receipt';

const messages: WithdrawalReceiptMessages = {
  unavailable: 'UNAVAILABLE',
  notFinal: 'NOT-FINAL',
  failed: 'FAILED',
};
const WID = '5b1f0a52-3c7e-4d19-8a66-0d2f6c9e41aa';

const pdf = (headers: Record<string, string> = {}) =>
  new Response(new Blob(['%PDF-1.7 fake'], { type: 'application/pdf' }), { status: 200, headers });

describe('buildReceiptUrl', () => {
  it('points at the withdrawal receipt route', () => {
    expect(buildReceiptUrl('https://api.example.com', WID)).toBe(
      `https://api.example.com/api/v1.0/Withdrawal/${WID}/receipt`,
    );
    expect(buildReceiptUrl('https://api.example.com///', WID)).toBe(
      `https://api.example.com/api/v1.0/Withdrawal/${WID}/receipt`,
    );
  });
  it('never lets an id change the path', () => {
    expect(buildReceiptUrl('https://a.b', '../x?y=1')).toBe('https://a.b/api/v1.0/Withdrawal/..%2Fx%3Fy%3D1/receipt');
  });
});

describe('fallbackReceiptFilename', () => {
  it('names the file after the withdrawal and drops anything else', () => {
    expect(fallbackReceiptFilename(WID)).toBe(`withdrawal-receipt-${WID}.pdf`);
    expect(fallbackReceiptFilename('../a/b"c')).toBe('withdrawal-receipt-abc.pdf');
    expect(fallbackReceiptFilename('///')).toBe('withdrawal-receipt.pdf');
  });
});

describe('requestWithdrawalReceipt', () => {
  it('sends the bearer, asks for a PDF, and hands the blob to the download with the server filename', async () => {
    const fetch = vi
      .fn()
      .mockResolvedValue(pdf({ 'content-disposition': `attachment; filename="withdrawal-receipt-${WID}.pdf"` }));
    const download = vi.fn();
    const r = await requestWithdrawalReceipt({
      baseUrl: 'https://api.example.com',
      withdrawalId: WID,
      accessToken: 'tok',
      messages,
      fetch,
      download,
    });
    expect(r).toEqual({ ok: true });
    const [url, init] = fetch.mock.calls[0];
    expect(url).toBe(`https://api.example.com/api/v1.0/Withdrawal/${WID}/receipt`);
    expect(init.method).toBe('GET');
    expect(init.headers.Authorization).toBe('Bearer tok');
    expect(init.headers.Accept).toContain('application/pdf');
    expect(init.headers.Accept).toContain('application/problem+json');
    expect(download).toHaveBeenCalledTimes(1);
    expect(download.mock.calls[0][1]).toBe(`withdrawal-receipt-${WID}.pdf`);
    expect(await (download.mock.calls[0][0] as Blob).text()).toContain('%PDF');
  });

  it('falls back to its own filename when the header is not readable', async () => {
    const download = vi.fn();
    await requestWithdrawalReceipt({
      baseUrl: 'https://a.b',
      withdrawalId: WID,
      accessToken: 't',
      messages,
      fetch: vi.fn().mockResolvedValue(pdf()),
      download,
    });
    expect(download.mock.calls[0][1]).toBe(`withdrawal-receipt-${WID}.pdf`);
  });

  it('a 401 asks the caller to sign in again and downloads nothing', async () => {
    const download = vi.fn();
    const r = await requestWithdrawalReceipt({
      baseUrl: 'https://a.b',
      withdrawalId: WID,
      accessToken: 't',
      messages,
      fetch: vi.fn().mockResolvedValue(new Response('', { status: 401 })),
      download,
    });
    expect(r).toEqual({ ok: false, reauth: true });
    expect(download).not.toHaveBeenCalled();
  });

  it.each([
    [404, 'UNAVAILABLE'],
    [403, 'UNAVAILABLE'],
    [409, 'NOT-FINAL'],
    [500, 'FAILED'],
  ])('a %s answers with the localized message and downloads nothing', async (status, message) => {
    const download = vi.fn();
    const r = await requestWithdrawalReceipt({
      baseUrl: 'https://a.b',
      withdrawalId: WID,
      accessToken: 't',
      messages,
      fetch: vi.fn().mockResolvedValue(new Response('', { status })),
      download,
    });
    expect(r).toEqual({ ok: false, message });
    expect(download).not.toHaveBeenCalled();
  });
});

describe('receiptErrorMessage', () => {
  it('uses the problem detail of other errors when there is one', async () => {
    const res = new Response(JSON.stringify({ status: 400, title: 't', detail: 'Specific detail' }), { status: 400 });
    expect(await receiptErrorMessage(res, messages)).toBe('Specific detail');
  });
  it('a 409 is the not-final message even with a body', async () => {
    const res = new Response(
      JSON.stringify({ status: 409, title: 't', detail: 'x', data: { code: 'receipt_not_final', message: 'x' } }),
      { status: 409 },
    );
    expect(await receiptErrorMessage(res, messages)).toBe('NOT-FINAL');
  });
  it('a non-JSON error body is the generic message', async () => {
    expect(await receiptErrorMessage(new Response('<html>', { status: 502 }), messages)).toBe('FAILED');
  });
});

describe('409 codes', () => {
  // the real zinc body: BaseController.Error puts the problem object (with its code) under `data`
  const nine = (code: string) =>
    new Response(
      JSON.stringify({ type: 'about:blank', title: 't', status: 409, detail: 'x', data: { code, message: 'x' } }),
      {
        status: 409,
      },
    );
  it('a code at the top level (not where zinc puts it) is NOT read as receipt_not_available', async () => {
    const flat = new Response(JSON.stringify({ status: 409, title: 't', code: 'receipt_not_available' }), {
      status: 409,
    });
    expect(await receiptErrorMessage(flat, messages)).toBe('NOT-FINAL');
  });
  it('receipt_not_final: the receipt is ready once the withdrawal is finished', async () => {
    expect(await receiptErrorMessage(nine('receipt_not_final'), messages)).toBe('NOT-FINAL');
  });
  it('receipt_not_available on a finished withdrawal says not available, never "wait"', async () => {
    expect(await receiptErrorMessage(nine('receipt_not_available'), messages)).toBe('UNAVAILABLE');
    const r = await requestWithdrawalReceipt({
      baseUrl: 'https://a.b',
      withdrawalId: WID,
      accessToken: 't',
      messages,
      fetch: vi.fn().mockResolvedValue(nine('receipt_not_available')),
      download: vi.fn(),
    });
    expect(r).toEqual({ ok: false, message: 'UNAVAILABLE' });
  });
  it('a 409 with an empty or unreadable body is still the not-final message', async () => {
    expect(await receiptErrorMessage(new Response('', { status: 409 }), messages)).toBe('NOT-FINAL');
  });
});
