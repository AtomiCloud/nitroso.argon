// @vitest-environment jsdom
/**
 * Mounts the create-withdrawal dialog against the REAL generated API client
 * (only `fetch` is faked), so zinc's actual failure shapes go through the real
 * HttpClient → toResult → dialog path. A failed create must show a clear
 * message, keep the dialog and form as typed, re-enable Request, and never
 * throw. Only a clear zinc 4xx rejection may say "nothing was withdrawn"
 * (dialog stays open, form as typed, Request enabled); every other failure is
 * "unconfirmed" (the withdrawal may exist): the dialog closes onto the
 * refreshed withdrawals list, so no quick duplicate retry.
 */
import { describe, it, expect, beforeAll, beforeEach, afterEach, vi, type Mock } from 'vitest';
import { tick } from 'svelte';
import { waitLocale } from 'svelte-i18n';
import { isKeypadInput, keypadInput, tapKeypad } from '../Wallets/keypad/keypad-test-utils';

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

const UNCONFIRMED = 'We could not confirm your withdrawal. Please check your withdrawals list before trying again.';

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
const requestButton = () => document.querySelector<HTMLButtonElement>('[data-testid="legacy-confirm"]') ?? undefined;
const amountInput = () => keypadInput();

/** open the dialog, type a valid card-refund amount and press Request */
async function requestWithdrawal(amount = '20') {
  component = new CreateWithdrawal({
    target: document.body,
    props: { userId: 'u1', wallet: { usable: 100 } as never },
  });
  dialogTrigger().click();
  await settle();
  tapKeypad(amount);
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

/**
 * the outcome is unknown: the unconfirmed message, the dialog closed onto the
 * refreshed list (Request no longer one click away), nothing thrown
 */
function expectUnconfirmed() {
  expect(m.toastError).toHaveBeenLastCalledWith(UNCONFIRMED);
  expect(m.toastInfo).not.toHaveBeenCalled();
  expect(m.invalidateAll).toHaveBeenCalledTimes(1);
  expect(dialogTrigger().getAttribute('aria-expanded'), 'dialog closed').toBe('false');
  expect(unhandled).toEqual([]);
}

const html = (status: number) => () =>
  Promise.resolve(new Response(`<html>${status}</html>`, { status, headers: { 'content-type': 'text/html' } }));

describe('CreateWithdrawal — outcome unknown: unconfirmed, dialog closed onto the refreshed list', () => {
  const unknownOutcomes: [string, () => Promise<Response>][] = [
    ['zinc 500 problem+json (no detail) — the staging case', () => json(500, ZINC_500, 'application/problem+json')],
    [
      'zinc 500 problem+json WITH a detail',
      () => json(500, { ...ZINC_500, detail: 'Npgsql 57P01 terminating connection' }, 'application/problem+json'),
    ],
    ['500 with an empty body', () => json(500, undefined)],
    ['network error', () => Promise.reject(new TypeError('Failed to fetch'))],
    ['non-JSON 502 from a proxy', html(502)],
    ['non-JSON 504 gateway timeout', html(504)],
    ['2xx with a null body', () => json(200, null)],
    ['2xx with a blank withdrawal id', () => json(200, { id: '  ' })],
  ];

  it.each(unknownOutcomes)('%s', async (_name, post) => {
    m.post = post;
    await requestWithdrawal();
    expectUnconfirmed();
  });

  it('a 500 sends exactly one create; reopening the dialog shows the form as typed', async () => {
    let posts = 0;
    m.post = () => {
      posts++;
      return json(500, ZINC_500, 'application/problem+json');
    };
    await requestWithdrawal();
    expectUnconfirmed();
    expect(posts).toBe(1);

    dialogTrigger().click();
    await settle();
    expect(dialogTrigger().getAttribute('aria-expanded')).toBe('true');
    expect(amountInput()!.value).toBe('20');
    expect(posts).toBe(1);
  });
});

describe('CreateWithdrawal — a clear zinc rejection: nothing was withdrawn', () => {
  it("a zinc 4xx with its own message shows that reason plus 'Nothing was withdrawn.'", async () => {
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

    expect(m.toastError).toHaveBeenCalledWith(`${detail} Nothing was withdrawn.`);
    expect(m.toastInfo).not.toHaveBeenCalled();
    // nothing was created, so no list refresh is needed
    expect(m.invalidateAll).not.toHaveBeenCalled();
    expectFormKept();
    expect(unhandled).toEqual([]);
  });

  it('a 4xx without its own message is treated as unconfirmed', async () => {
    m.post = () =>
      json(
        400,
        { type: 'https://tools.ietf.org/html/rfc9110#section-15.5.1', title: 'Bad Request', status: 400 },
        'application/problem+json',
      );
    await requestWithdrawal();
    expectUnconfirmed();
  });
});

describe('CreateWithdrawal — zinc rejects the PayNow legal name', () => {
  const payNowInput = () =>
    document.querySelector<HTMLInputElement>('input[placeholder="8-digit PayNow mobile number"]');
  const payeeInput = () => document.querySelector<HTMLInputElement>('input[autocomplete="name"]');
  const problem = (code: string, detail: string) => () =>
    json(
      400,
      {
        type: `https://api.zinc.test/docs/nitroso/zinc/api/v1/${code}`,
        title: 'Invalid payee name',
        status: 400,
        detail,
        traceId: 'x',
        data: { code, detail },
      },
      'application/problem+json',
    );

  async function type(input: HTMLInputElement | null, value: string) {
    expect(input).toBeTruthy();
    if (isKeypadInput(input)) {
      tapKeypad(value);
      await settle();
      return;
    }
    input!.value = value;
    input!.dispatchEvent(new Event('input'));
    await settle();
  }

  /** open, unlock PayNow (amount above the 50 pool), fill it in and press Request */
  async function requestPayNow(name = 'Tan Ah Kow') {
    component = new CreateWithdrawal({
      target: document.body,
      props: { userId: 'u1', wallet: { usable: 100 } as never },
    });
    dialogTrigger().click();
    await settle();
    await type(amountInput(), '60');
    buttons()
      .find(b => b.getAttribute('role') === 'radio' && b.textContent?.includes('PayNow'))!
      .click();
    await settle();
    await type(payNowInput(), '91234567');
    await type(payeeInput(), name);
    expect(requestButton()!.disabled).toBe(false);
    requestButton()!.click();
    await settle();
  }

  const fieldAlert = () => payeeInput()!.closest('div')!.querySelector('[role="alert"]');

  it('payee_name_required is shown at the name field and nothing was withdrawn', async () => {
    const detail = 'A legal payee name is required for a PayNow withdrawal.';
    m.post = problem('payee_name_required', detail);
    await requestPayNow();

    expect(fieldAlert()?.textContent?.trim()).toBe('Enter your full legal name before requesting a PayNow withdrawal.');
    expect(payeeInput()!.getAttribute('aria-invalid')).toBe('true');
    // the known code is explained in the user's own language (zinc's English detail is only the fallback)
    expect(m.toastError).toHaveBeenCalledWith(
      'Enter the full name registered with your PayNow account. Nothing was withdrawn.',
    );
    expect(m.invalidateAll).not.toHaveBeenCalled();
    expect(dialogTrigger().getAttribute('aria-expanded'), 'dialog still open').toBe('true');
    expect(payeeInput()!.value).toBe('Tan Ah Kow');
    expect(unhandled).toEqual([]);

    // editing the name clears zinc's verdict
    await type(payeeInput(), 'Tan Ah Kow Jr.');
    expect(fieldAlert()).toBeNull();
    expect(requestButton()!.disabled).toBe(false);
  });

  it('payee_name_invalid is shown at the name field and nothing was withdrawn', async () => {
    const detail = "Payee name must be 2-140 characters containing letters, spaces or .,'-/@&().";
    m.post = problem('payee_name_invalid', detail);
    await requestPayNow();

    expect(fieldAlert()?.textContent?.trim()).toBe(
      "This name was not accepted. Use the exact name on your bank account (letters, spaces and . , ' - only).",
    );
    expect(m.toastError).toHaveBeenCalledWith('That name is not valid for PayNow. Nothing was withdrawn.');
    expect(dialogTrigger().getAttribute('aria-expanded'), 'dialog still open').toBe('true');
  });

  it('the field error is linked to the input for screen readers', async () => {
    m.post = problem('payee_name_required', 'A legal payee name is required for a PayNow withdrawal.');
    await requestPayNow();
    const ids = payeeInput()!.getAttribute('aria-describedby')!.split(' ');
    expect(ids).toHaveLength(2);
    expect(ids.map(id => document.getElementById(id)?.textContent?.trim())).toEqual([
      'Use the exact name on the bank account linked to this PayNow number. A wrong name can make the payout fail.',
      'Enter your full legal name before requesting a PayNow withdrawal.',
    ]);

    // a client-side error is linked too (and the server one dropped once edited)
    await type(payeeInput(), 'Tan & Co');
    const now = payeeInput()!.getAttribute('aria-describedby')!.split(' ');
    expect(now.map(id => document.getElementById(id)?.textContent?.trim())).toEqual([
      'Use the exact name on the bank account linked to this PayNow number. A wrong name can make the payout fail.',
      "Use only letters, spaces and . , ' -",
    ]);
  });

  it('a rejection arriving after the user edited the name is not pinned to the new name', async () => {
    let reject!: () => void;
    m.post = () =>
      new Promise<Response>(resolve => {
        reject = () =>
          resolve(
            new Response(
              JSON.stringify({
                type: 'https://api.zinc.test/docs/nitroso/zinc/api/v1/payee_name_invalid',
                title: 'Invalid payee name',
                status: 400,
                detail: 'Payee name must be valid.',
                traceId: 'x',
              }),
              { status: 400, headers: { 'content-type': 'application/problem+json' } },
            ),
          );
      });
    await requestPayNow('Tan Ah Kow');
    // still in flight: the user fixes the name
    await type(payeeInput(), 'Tan Ah Kow Jr.');
    reject();
    await settle();

    expect(m.toastError).toHaveBeenCalledWith('That name is not valid for PayNow. Nothing was withdrawn.');
    expect(fieldAlert()).toBeNull();
    expect(payeeInput()!.getAttribute('aria-invalid')).toBe('false');
  });

  it('a 5xx is still unconfirmed, never pinned to the name field', async () => {
    m.post = () => json(500, ZINC_500, 'application/problem+json');
    await requestPayNow();
    expectUnconfirmed();
  });
});

describe('CreateWithdrawal — success is unchanged', () => {
  const created = { id: 'w1', createAt: '2026-12-18T00:00:00Z', status: {}, record: {}, complete: {} };

  it('a created withdrawal shows the success toast, closes the dialog and reloads', async () => {
    m.post = () => json(200, created);
    await requestWithdrawal();

    expect(m.toastInfo).toHaveBeenCalledWith('Successfully requested withdrawal of S$20.00 from your USABLE balance.');
    expect(m.toastError).not.toHaveBeenCalled();
    expect(m.invalidateAll).toHaveBeenCalledTimes(1);
    expect(dialogTrigger().getAttribute('aria-expanded'), 'dialog closed').toBe('false');
  });

  it('a failing page reload after a successful create does not surface as an unhandled rejection', async () => {
    m.post = () => json(200, created);
    m.invalidateAll = vi.fn(() =>
      Promise.reject(new TypeError("Cannot read properties of null (reading 'principal')")),
    );
    await requestWithdrawal();

    expect(m.toastInfo).toHaveBeenCalledTimes(1);
    expect(dialogTrigger().getAttribute('aria-expanded'), 'dialog closed').toBe('false');
    expect(unhandled).toEqual([]);
  });
});
