// @vitest-environment jsdom
/**
 * Mounts the create-withdrawal dialog against the REAL generated API client
 * (only `fetch` is faked), so zinc's actual failure shapes go through the real
 * HttpClient → toResult → dialog path. A failed create must show a clear
 * message, keep the dialog and form as typed, re-enable Request, and never
 * throw.
 */
import { describe, it, expect, beforeAll, beforeEach, afterEach, vi, type Mock } from 'vitest';
import { tick } from 'svelte';
import { waitLocale } from 'svelte-i18n';

const m = vi.hoisted(() => ({
  post: null as unknown as () => Promise<Response>,
  toastError: null as unknown as Mock<unknown[], void>,
  toastInfo: null as unknown as Mock<unknown[], void>,
  invalidateAll: null as unknown as Mock<[], Promise<void>>,
}));

vi.mock('$app/stores', async () => {
  const { readable } = await import('svelte/store');
  return { page: readable({ data: { locale: 'en' } }) };
});

vi.mock('$app/navigation', () => ({ invalidateAll: () => m.invalidateAll() }));

vi.mock('svelte-sonner', () => ({
  toast: {
    info: (...a: unknown[]) => m.toastInfo(...a),
    error: (...a: unknown[]) => m.toastError(...a),
  },
}));

function json(status: number, body: unknown, contentType = 'application/json'): Promise<Response> {
  return Promise.resolve(
    new Response(body === undefined ? null : JSON.stringify(body), {
      status,
      headers: { 'content-type': contentType },
    }),
  );
}

vi.mock('../../../../store', async () => {
  const { readable } = await import('svelte/store');
  const { Api } = await import('$lib/api/core/Api');
  const fakeFetch = (url: string, init?: RequestInit): Promise<Response> => {
    if (init?.method === 'POST') return m.post();
    if (url.includes('/Fee/')) return json(200, { percentage: 0, flatAmount: 0, cap: null });
    if (url.includes('settings/current'))
      return json(200, { cardRefundEnabled: true, payNowMode: 'FallbackOnly', sweepEnabled: false });
    if (url.includes('/refundable')) return json(200, { pool: 50, windowDays: 90 });
    return json(404, undefined);
  };
  return { api: readable(new Api({ baseUrl: 'http://zinc.test', customFetch: fakeFetch as typeof fetch })) };
});

const { default: CreateWithdrawal } = await import('./CreateWithdrawal.svelte');

const GENERIC = 'Something went wrong, nothing was withdrawn. Please try again.';

// zinc's unhandled 500: ASP.NET's default problem body — no `detail`
const ZINC_500 = {
  type: 'https://tools.ietf.org/html/rfc9110#section-15.6.1',
  title: 'An error occurred while processing your request.',
  status: 500,
  traceId: '00-abc-def-00',
};

let component: InstanceType<typeof CreateWithdrawal> | null = null;
const unhandled: unknown[] = [];
const onUnhandled = (e: PromiseRejectionEvent) => unhandled.push(e.reason);
const onProcessUnhandled = (e: unknown) => unhandled.push(e);

async function settle() {
  for (let i = 0; i < 8; i++) {
    await new Promise(r => setTimeout(r, 0));
    await tick();
  }
}

const buttons = () => [...document.querySelectorAll<HTMLButtonElement>('button')];
const dialogTrigger = () => buttons().find(b => b.textContent?.includes('Make a Withdrawal'))!;
const requestButton = () => buttons().find(b => b.textContent?.includes('Request Withdrawal'));
const amountInput = () => document.querySelector<HTMLInputElement>('input[inputmode="numeric"]');

/** open the dialog, type a valid card-refund amount and press Request */
async function requestWithdrawal(amount = '20') {
  component = new CreateWithdrawal({
    target: document.body,
    props: { userId: 'u1', wallet: { usable: 100 } as never },
  });
  dialogTrigger().click();
  await settle();
  const input = amountInput()!;
  input.value = amount;
  input.dispatchEvent(new Event('input'));
  await settle();
  expect(requestButton()!.disabled).toBe(false);
  requestButton()!.click();
  await settle();
}

/** the dialog is still open, the amount is as typed, and Request can be pressed again */
function expectFormKept(amount = '20') {
  expect(dialogTrigger().getAttribute('aria-expanded'), 'dialog still open').toBe('true');
  expect(requestButton(), 'dialog still open').toBeTruthy();
  expect(amountInput()!.value).toBe(amount);
  expect(requestButton()!.disabled).toBe(false);
}

beforeAll(async () => {
  await waitLocale('en');
});

beforeEach(() => {
  m.toastError = vi.fn();
  m.toastInfo = vi.fn();
  m.invalidateAll = vi.fn(() => Promise.resolve());
  unhandled.length = 0;
  window.addEventListener('unhandledrejection', onUnhandled);
  process.on('unhandledRejection', onProcessUnhandled);
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
  component?.$destroy();
  component = null;
  document.body.innerHTML = '';
  window.removeEventListener('unhandledrejection', onUnhandled);
  process.off('unhandledRejection', onProcessUnhandled);
  vi.restoreAllMocks();
});

describe('CreateWithdrawal — a failed create shows an error and keeps the form', () => {
  it('zinc 500 problem+json (no detail): generic message, form kept, no throw', async () => {
    m.post = () => json(500, ZINC_500, 'application/problem+json');
    await requestWithdrawal();

    expect(m.toastError).toHaveBeenCalledWith(GENERIC);
    expect(m.toastInfo).not.toHaveBeenCalled();
    expect(m.invalidateAll).not.toHaveBeenCalled();
    expectFormKept();
    expect(unhandled).toEqual([]);
  });

  it('pressing Request again after a 500 retries and fails cleanly again', async () => {
    m.post = () => json(500, ZINC_500, 'application/problem+json');
    await requestWithdrawal();
    requestButton()!.click();
    await settle();

    expect(m.toastError).toHaveBeenCalledTimes(2);
    expect(m.toastError).toHaveBeenLastCalledWith(GENERIC);
    expectFormKept();
    expect(unhandled).toEqual([]);
  });

  it('network error: generic message, form kept', async () => {
    m.post = () => Promise.reject(new TypeError('Failed to fetch'));
    await requestWithdrawal();

    expect(m.toastError).toHaveBeenCalledWith(GENERIC);
    expectFormKept();
    expect(unhandled).toEqual([]);
  });

  it('non-JSON 502 from a proxy: generic message, form kept', async () => {
    m.post = () =>
      Promise.resolve(
        new Response('<html>Bad Gateway</html>', { status: 502, headers: { 'content-type': 'text/html' } }),
      );
    await requestWithdrawal();

    expect(m.toastError).toHaveBeenCalledWith(GENERIC);
    expectFormKept();
    expect(unhandled).toEqual([]);
  });

  it('500 with an empty body: generic message, form kept', async () => {
    m.post = () => json(500, undefined);
    await requestWithdrawal();

    expect(m.toastError).toHaveBeenCalledWith(GENERIC);
    expectFormKept();
    expect(unhandled).toEqual([]);
  });

  it('a deliberate zinc rejection (4xx with a message) shows that message', async () => {
    const detail = 'The refundable pool (SGD 10.00) does not cover the net withdrawal amount (SGD 20.00)';
    m.post = () =>
      json(
        400,
        {
          type: 'https://api.zinc.test/docs/nitroso/zinc/api/v1/insufficient_refundable_pool',
          title: 'Insufficient refundable pool',
          status: 400,
          detail,
          traceId: 'x',
          data: {},
        },
        'application/problem+json',
      );
    await requestWithdrawal();

    expect(m.toastError).toHaveBeenCalledWith(detail);
    expectFormKept();
  });

  it('2xx with a null body: does not claim success, points at the list', async () => {
    m.post = () => json(200, null);
    await requestWithdrawal();

    expect(m.toastInfo).not.toHaveBeenCalled();
    expect(m.toastError).toHaveBeenCalledWith(
      'We could not confirm your withdrawal. Please check your withdrawals list before trying again.',
    );
    expect(m.invalidateAll).toHaveBeenCalledTimes(1);
    expectFormKept();
    expect(unhandled).toEqual([]);
  });

  it('a failing page reload after a successful create does not surface as an unhandled rejection', async () => {
    m.post = () => json(200, { id: 'w1', createAt: '2026-12-18T00:00:00Z', status: {}, record: {}, complete: {} });
    m.invalidateAll = vi.fn(() =>
      Promise.reject(new TypeError("Cannot read properties of null (reading 'principal')")),
    );
    await requestWithdrawal();

    expect(m.toastInfo).toHaveBeenCalledTimes(1);
    expect(dialogTrigger().getAttribute('aria-expanded'), 'dialog closed').toBe('false');
    expect(unhandled).toEqual([]);
  });
});

describe('CreateWithdrawal — success is unchanged', () => {
  it('a created withdrawal shows the success toast, closes the dialog and reloads', async () => {
    m.post = () => json(200, { id: 'w1', createAt: '2026-12-18T00:00:00Z', status: {}, record: {}, complete: {} });
    await requestWithdrawal();

    expect(m.toastInfo).toHaveBeenCalledWith('Successfully requested withdrawal of $20.00 from your USABLE balance.');
    expect(m.toastError).not.toHaveBeenCalled();
    expect(m.invalidateAll).toHaveBeenCalledTimes(1);
    expect(dialogTrigger().getAttribute('aria-expanded'), 'dialog closed').toBe('false');
  });
});
