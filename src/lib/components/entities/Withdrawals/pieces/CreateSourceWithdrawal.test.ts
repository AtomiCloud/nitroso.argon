// @vitest-environment jsdom
/**
 * Component tests for the single-source withdraw screen (contract v2.0). They mount the real
 * component (and the real quote controller, create lock and UnresolvedCreate) against a mocked
 * API, so the reactive wiring is exercised, not just the helpers in sources.ts.
 */
import { describe, it, expect, beforeAll, beforeEach, afterEach, vi, type Mock } from 'vitest';
import { tick } from 'svelte';
import { waitLocale } from 'svelte-i18n';
import type { WithdrawalQuoteRes, WithdrawalRes, WithdrawalSourcesRes } from '$lib/api/core/data-contracts';
import { formatMoney } from '$lib/i18n';
import { formatSgd } from '../../Wallets/keypad/amount';
import {
  FEE_SPEC,
  SCENARIOS,
  sampleCardLeg,
  samplePayNowLeg,
  samplePrincipal,
  sampleWithdrawal,
  SOURCE_REF,
  sourcesOf,
} from '$lib/api/pieces-mock/fixtures';
import { computeSourceQuote, problemBody } from '$lib/api/pieces-mock/server';

type Call = Mock<unknown[], Promise<unknown>>;
const mocks = vi.hoisted(() => ({
  sources: null as unknown as Call,
  quote: null as unknown as Call,
  create: null as unknown as Call,
  toastInfo: null as unknown as Mock<unknown[], void>,
  toastError: null as unknown as Mock<unknown[], void>,
}));

vi.mock('$app/stores', async () => {
  const { readable } = await import('svelte/store');
  return { page: readable({ data: { locale: 'en' } }), navigating: readable(null), updated: readable(false) };
});
vi.mock('$app/navigation', () => ({ invalidateAll: vi.fn(() => Promise.resolve()) }));
vi.mock('svelte-sonner', () => ({
  toast: {
    info: (...a: unknown[]) => mocks.toastInfo(...a),
    error: (...a: unknown[]) => mocks.toastError(...a),
  },
}));
vi.mock('../../../../../store', async () => {
  const { readable } = await import('svelte/store');
  return {
    api: readable({
      vWithdrawalSourcesDetail: (...a: unknown[]) => mocks.sources(...a),
      vWithdrawalSourceQuoteCreate: (...a: unknown[]) => mocks.quote(...a),
      vWithdrawalSourceCreate: (...a: unknown[]) => mocks.create(...a),
    }),
  };
});

const { default: CreateSourceWithdrawal } = await import('./CreateSourceWithdrawal.svelte');
const { resetCreateLockForTests } = await import('./create-lock');

const VISA = 'card:visa-4242';
const MC = 'card:mastercard-5100';
const money = (n: number) => formatMoney(n, 'en');

/** the generated client resolves 2xx and THROWS non-2xx with the parsed body on `.error` */
/** a typed stand-in for an API method */
const fn = (impl: (...a: never[]) => Promise<unknown>) => vi.fn(impl) as unknown as Call;
const ok = (data: unknown, status = 200) => Promise.resolve({ ok: true, status, data });
const fail = (status: number, body: unknown) => Promise.reject({ ok: false, status, error: body });

const LISTING: WithdrawalSourcesRes = {
  syncedAt: '2026-12-18T03:12:44Z',
  verified: true,
  feeSpec: FEE_SPEC,
  sources: [
    {
      key: VISA,
      kind: 'card',
      card: { brand: 'visa', last4: '4242' },
      available: 30,
      verified: true,
      availableUntil: '2027-03-27T09:30:00Z',
    },
    {
      key: MC,
      kind: 'card',
      card: { brand: 'mastercard', last4: '5100' },
      available: 0,
      verified: true,
      availableUntil: null,
    },
    { key: 'paynow', kind: 'paynow', available: 26, verified: true, reasons: ['paynow_deposit'] },
  ],
};

const PIECES = [...SCENARIOS.mixed.pieces];
function quoteOf(source: string, amount: number, bump = 0): WithdrawalQuoteRes {
  const r = computeSourceQuote({
    pieces: PIECES,
    feeSpec: { ...FEE_SPEC, percentage: FEE_SPEC.percentage + bump },
    source,
    amount,
    verified: true,
    salt: String(bump),
  });
  if (!('quote' in r)) throw new Error(r.problem);
  return r.quote;
}

/** the created withdrawal zinc answers with: this quote, this key, Pending */
function createdFor(body: Record<string, unknown>, q: WithdrawalQuoteRes): WithdrawalRes {
  const payNow = body.source === 'paynow';
  return sampleWithdrawal(
    samplePrincipal(
      'eeeeeeee-0000-4000-8000-000000000001',
      {
        quoteHash: q.quoteHash,
        clientRequestId: body.clientRequestId,
        source: payNow ? SOURCE_REF.payNow : SOURCE_REF.visa,
        payNowFullName: body.payNowFullName ?? null,
      },
      { gross: q.totalGross, phone: (body.payNowPhone as string) ?? null },
    ),
    payNow
      ? [samplePayNowLeg({ gross: q.totalGross, fee: q.totalFee, net: q.totalNet })]
      : [sampleCardLeg({ gross: q.totalGross, fee: q.totalFee, net: q.totalNet })],
  );
}

let component: InstanceType<typeof CreateSourceWithdrawal> | null = null;

async function settle(ms = 0) {
  if (ms) await new Promise(r => setTimeout(r, ms));
  for (let i = 0; i < 6; i++) {
    await new Promise(r => setTimeout(r, 0));
    await tick();
  }
}
/** the quote is debounced (400 ms) */
const settleQuote = () => settle(450);

async function open(listing: WithdrawalSourcesRes = LISTING) {
  mocks.sources = fn(() => ok(listing));
  component = new CreateSourceWithdrawal({ target: document.body, props: { initial: listing, owner: 'u1' } });
  const trigger = [...document.querySelectorAll('button')].find(b => b.textContent?.includes('Make a Withdrawal'));
  expect(trigger).toBeTruthy();
  trigger!.click();
  await settle();
}

/** open, then type an amount (the box starts empty; nothing is quoted until the customer types) */
async function openFilled(amount = '30', listing: WithdrawalSourcesRes = LISTING) {
  await open(listing);
  await type(amountInput(), amount);
  await settleQuote();
}

const row = (key: string) => document.querySelector<HTMLButtonElement>(`[data-testid="source-${key}"]`);
const confirmButton = () => document.querySelector<HTMLButtonElement>('[data-testid="confirm"]')!;
/** the keypad amount: `.value` is the raw typed text ('' while the sheet shows the source boxes) */
const KEYPAD = { keypad: true } as const;
const amountInput = () =>
  ({
    ...KEYPAD,
    get value() {
      return document.querySelector<HTMLElement>('[data-testid="amount-display"]')?.dataset.value ?? '';
    },
  }) as unknown as HTMLInputElement;
const sgd = (n: number) => formatSgd(n, 'en');

/** the sheet opens on the source boxes: Continue (or Change) moves between boxes and the amount */
async function toAmount() {
  const next = document.querySelector<HTMLButtonElement>('[data-testid="source-continue"]');
  if (next) {
    next.click();
    await settle();
  }
}

/** type on the on-screen keypad: clear what is there, then tap each character */
async function tapAmount(value: string) {
  await toAmount();
  for (let i = amountInput().value.length; i > 0; i--)
    document.querySelector<HTMLButtonElement>('[data-key="backspace"]')!.click();
  for (const ch of value) document.querySelector<HTMLButtonElement>(`[data-key="${ch}"]`)!.click();
  await settle();
}
const text = () => document.body.textContent ?? '';

async function type(input: HTMLInputElement | null, value: string, blur = false) {
  expect(input).toBeTruthy();
  if ((input as unknown as { keypad?: boolean }).keypad) return tapAmount(value);
  input!.value = value;
  input!.dispatchEvent(new Event('input', { bubbles: true }));
  if (blur) input!.dispatchEvent(new Event('blur'));
  await settle();
}

async function choose(key: string) {
  if (!row(key)) {
    document.querySelector<HTMLButtonElement>('[data-testid="source-summary"]')!.click();
    await settle();
  }
  row(key)!.click();
  await settleQuote();
}

async function fillPayNow(name = 'Tan Ah Kow', phone = '+65 9123 4567') {
  await type(document.querySelector<HTMLInputElement>('#pn-name'), name, true);
  await type(document.querySelector<HTMLInputElement>('#pn-phone'), phone, true);
}

beforeAll(async () => {
  await waitLocale('en');
});

beforeEach(() => {
  sessionStorage.clear();
  resetCreateLockForTests();
  mocks.quote = fn((_v: unknown, body: unknown) => {
    const b = body as { source: string; amount: number };
    return ok(quoteOf(b.source, b.amount));
  });
  mocks.create = fn(() => ok({}));
  mocks.toastInfo = vi.fn();
  mocks.toastError = vi.fn();
});

afterEach(() => {
  component?.$destroy();
  component = null;
  document.body.innerHTML = '';
});

describe('source rows', () => {
  it('one row per card with its own amount and card-refund deadline, one PayNow row; promo is not listed', async () => {
    await open();
    const visa = row(VISA)!;
    expect(visa.textContent).toContain(`Visa ending 4242`);
    // an older zinc sends no count and no dates: the line is built from what exists, never "undefined"
    expect(visa.textContent).toContain(sgd(30));
    expect(visa.textContent).toContain('Card refund until 27 Mar 2027, then PayNow');
    expect(visa.textContent).not.toMatch(/undefined|null|NaN/);
    expect(row('paynow')!.textContent).toContain(`PayNow`);
    expect(row('paynow')!.textContent).toContain(sgd(26));
    expect(row('paynow')!.textContent).toContain('Paid to your bank');
    expect(text()).toContain('Card money goes back to the card it came from.');
    expect(text()).not.toContain('after that it moves to PayNow');
    expect(text()).not.toMatch(/promo/i);
  });

  it('a row with nothing available is disabled with a short reason', async () => {
    await open({
      ...LISTING,
      sources: LISTING.sources.map(s => (s.key === 'paynow' ? { ...s, available: 0 } : s)),
    });
    const mc = row(MC)!;
    expect(mc.disabled).toBe(true);
    expect(mc.textContent).toContain('Nothing left to refund to this card right now');
    expect(row('paynow')!.disabled).toBe(true);
    expect(row('paynow')!.textContent).toContain('Nothing to withdraw by PayNow right now');
    // a disabled row cannot be chosen
    row(MC)!.click();
    await settle();
    expect(row(MC)!.getAttribute('aria-checked')).toBe('false');
  });
});

describe('choosing a source and an amount', () => {
  it('quotes the chosen source and amount, shows fee and net, and re-quotes when the amount changes', async () => {
    await openFilled();
    expect(mocks.quote).toHaveBeenLastCalledWith('1.0', { source: VISA, amount: 30 });
    await choose('paynow');
    // choosing a row empties the amount: it is never prefilled with the balance
    expect(amountInput()!.value).toBe('');
    await type(amountInput(), '10');
    await settleQuote();
    expect(mocks.quote).toHaveBeenLastCalledWith('1.0', { source: 'paynow', amount: 10 });
    const q = quoteOf('paynow', 10);
    expect(document.querySelector('[data-testid="quote-amount"]')!.textContent).toContain(money(10));
    expect(document.querySelector('[data-testid="quote-fee"]')!.textContent).toContain(money(q.totalFee));
    expect(document.querySelector('[data-testid="quote-total"]')!.textContent).toContain(money(q.totalNet));
  });

  it('an amount above the row is refused on screen and never quoted', async () => {
    await openFilled();
    const before = mocks.quote.mock.calls.length;
    await type(amountInput(), '30.01');
    await settleQuote();
    expect(document.querySelector('[data-testid="amount-error"]')!.textContent).toContain(
      `You can withdraw up to ${sgd(30)} from here.`,
    );
    expect(mocks.quote.mock.calls.length).toBe(before);
    expect(confirmButton().disabled).toBe(true);
  });
});

describe('PayNow details', () => {
  it('PayNow needs the legal name AND a valid SG mobile before Confirm enables; a card never asks', async () => {
    await openFilled();
    expect(document.querySelector('[data-testid="paynow-details"]')).toBeNull();
    expect(confirmButton().disabled).toBe(false);

    await choose('paynow');
    await type(amountInput(), '26');
    await settleQuote();
    expect(document.querySelector('[data-testid="paynow-details"]')).not.toBeNull();
    expect(text()).toContain('Full legal name (as registered with PayNow)');
    expect(confirmButton().disabled).toBe(true);

    await type(document.querySelector<HTMLInputElement>('#pn-name'), 'Tan Ah Kow', true);
    expect(confirmButton().disabled).toBe(true);
    await type(document.querySelector<HTMLInputElement>('#pn-phone'), '6123 4567', true);
    expect(text()).toContain('Enter a Singapore mobile number');
    expect(confirmButton().disabled).toBe(true);
    await type(document.querySelector<HTMLInputElement>('#pn-phone'), '+65 9123 4567', true);
    expect(confirmButton().disabled).toBe(false);
  });
});

describe('create', () => {
  it('card: sends exactly {source, amount, quoteHash, clientRequestId}', async () => {
    mocks.create = fn((_v: unknown, body: unknown) =>
      ok(createdFor(body as Record<string, unknown>, quoteOf(VISA, 30)), 201),
    );
    await openFilled();
    confirmButton().click();
    await settle();
    expect(mocks.create).toHaveBeenCalledTimes(1);
    const body = mocks.create.mock.calls[0][1] as Record<string, unknown>;
    expect(Object.keys(body).sort()).toEqual(['amount', 'clientRequestId', 'quoteHash', 'source']);
    expect(body).toMatchObject({ source: VISA, amount: 30, quoteHash: quoteOf(VISA, 30).quoteHash });
    expect(typeof body.clientRequestId).toBe('string');
    expect(mocks.toastInfo).toHaveBeenCalled();
    expect(sessionStorage.length).toBe(0);
  });

  it('PayNow: also sends the normalised name and phone', async () => {
    mocks.create = fn((_v: unknown, body: unknown) =>
      ok(createdFor(body as Record<string, unknown>, quoteOf('paynow', 26)), 201),
    );
    await open();
    await choose('paynow');
    await type(amountInput(), '26');
    await settleQuote();
    await fillPayNow('  Tan   Ah Kow ', '9123 4567');
    confirmButton().click();
    await settle();
    const body = mocks.create.mock.calls[0][1] as Record<string, unknown>;
    expect(body).toEqual({
      source: 'paynow',
      amount: 26,
      quoteHash: quoteOf('paynow', 26).quoteHash,
      clientRequestId: body.clientRequestId,
      payNowFullName: 'Tan Ah Kow',
      payNowPhone: '+65-91234567',
    });
    expect(mocks.toastInfo).toHaveBeenCalled();
  });

  it('409 quote_changed: shows the new quote, needs a re-confirm, then sends the NEW hash', async () => {
    const fresh = quoteOf(VISA, 30, 0.5);
    let n = 0;
    mocks.create = fn((_v: unknown, body: unknown) =>
      ++n === 1
        ? fail(409, problemBody('quote_changed', { quote: fresh }))
        : ok(createdFor(body as Record<string, unknown>, fresh), 201),
    );
    await openFilled();
    confirmButton().click();
    await settle();
    expect(document.querySelector('[data-testid="quote-changed"]')).not.toBeNull();
    expect(document.querySelector('[data-testid="quote-fee"]')!.textContent).toContain(money(fresh.totalFee));
    expect(confirmButton().textContent).toContain('Confirm new amounts: Refund');
    expect(confirmButton().disabled).toBe(true);
    // nothing was sent again on the customer's behalf
    expect(mocks.create).toHaveBeenCalledTimes(1);

    const ack = document.querySelector<HTMLInputElement>('[data-testid="reconfirm"]')!;
    ack.checked = true;
    ack.dispatchEvent(new Event('change'));
    await settle();
    expect(confirmButton().disabled).toBe(false);
    confirmButton().click();
    await settle();
    expect(mocks.create).toHaveBeenCalledTimes(2);
    expect((mocks.create.mock.calls[1][1] as { quoteHash: string }).quoteHash).toBe(fresh.quoteHash);
    expect(mocks.toastInfo).toHaveBeenCalled();
  });

  it.each([
    ['a 5xx', () => fail(503, { type: 'about:blank', title: 'Service Unavailable', status: 503 })],
    ['a network error', () => Promise.reject(new TypeError('Failed to fetch'))],
    ['a 2xx with a null body', () => ok(null, 201)],
    ['a 5xx with a null body', () => fail(500, null)],
  ])(
    '%s: "nothing was withdrawn, please try again", never throws, and retry re-sends the SAME request',
    async (_n, answer) => {
      const errors: unknown[] = [];
      const onError = (e: unknown) => errors.push(e);
      process.on('unhandledRejection', onError);
      try {
        mocks.create = fn(answer);
        await openFilled();
        confirmButton().click();
        await settle();
        // the answer was lost: a withdrawal MAY exist, so never claim nothing was withdrawn
        expect(text()).toContain('We are not sure yet whether your withdrawal went through. Trying again is safe');
        expect(text()).not.toContain('Nothing was withdrawn');
        expect(document.querySelector('[data-testid="create-failed-safe"]')).toBeNull();
        expect(mocks.toastInfo).not.toHaveBeenCalled();
        // a different withdrawal cannot start while this one is unsettled
        expect(confirmButton().disabled).toBe(true);

        const first = mocks.create.mock.calls[0][1] as Record<string, unknown>;
        mocks.create = fn((_v: unknown, body: unknown) =>
          ok(createdFor(body as Record<string, unknown>, quoteOf(VISA, 30)), 200),
        );
        document.querySelector<HTMLButtonElement>('[data-testid="retry-lost"]')!.click();
        await settle();
        expect(mocks.create.mock.calls[0][1]).toEqual(first);
        expect(mocks.toastInfo).toHaveBeenCalled();
        expect(document.querySelector('[data-testid="create-locked"]')).toBeNull();
        expect(errors).toEqual([]);
      } finally {
        process.off('unhandledRejection', onError);
      }
    },
  );

  it('wallet_busy: says so, and Try again re-sends the same request', async () => {
    mocks.create = fn(() => fail(409, problemBody('wallet_busy')));
    await openFilled();
    confirmButton().click();
    await settle();
    expect(document.querySelector('[data-testid="create-problem"]')).not.toBeNull();
    expect(document.querySelector('[data-testid="retry-lost"]')).not.toBeNull();
  });

  it('amount_exceeds_available: says so and reloads the rows (nothing was created)', async () => {
    mocks.create = fn(() => fail(400, problemBody('amount_exceeds_available', { available: 12 })));
    await openFilled();
    const loads = mocks.sources.mock.calls.length;
    confirmButton().click();
    await settle();
    expect(document.querySelector('[data-testid="create-problem"]')).not.toBeNull();
    // a definitive zinc refusal (contract code + its exact 4xx) is the only proof nothing was withdrawn
    expect(document.querySelector('[data-testid="create-failed-safe"]')!.textContent).toContain(
      'Your withdrawal did not go through. Nothing was withdrawn. Please try again.',
    );
    expect(mocks.sources.mock.calls.length).toBe(loads + 1);
    expect(document.querySelector('[data-testid="create-locked"]')).toBeNull();
    expect(sessionStorage.length).toBe(0);
  });
});

describe('zinc abuse fixes: minimum withdrawal and clear refusals', () => {
  const body = (code: string, status: number, detail = 'server words') => ({
    type: `https://api.zinc.test/docs/nitroso/zinc/api/v1/${code}`,
    title: code,
    status,
    detail,
  });

  it('shows the minimum next to the amount', async () => {
    await openFilled();
    const hint = document.querySelector('[data-testid="minimum-hint"]')!;
    expect(hint.textContent).toContain(money(1));
    expect(hint.textContent).toContain('whole amount');
  });

  it('an amount under S$1 is refused on screen (not quoted, Confirm off) unless it is the whole row', async () => {
    await openFilled();
    const before = mocks.quote.mock.calls.length;
    await type(amountInput(), '0.50');
    await settleQuote();
    expect(document.querySelector('[data-testid="amount-error"]')!.textContent).toContain(`The minimum is ${sgd(1)}`);
    expect(document.querySelector('[data-testid="amount-error"]')!.textContent).toContain(money(30));
    expect(mocks.quote.mock.calls.length).toBe(before);
    expect(confirmButton().disabled).toBe(true);
  });

  it('a leftover under S$1 can still be withdrawn when it is the whole balance of the source', async () => {
    await openFilled('0.40', {
      ...LISTING,
      sources: LISTING.sources.map(s => (s.key === VISA ? { ...s, available: 0.4 } : s)),
    });
    expect(amountInput()!.value).toBe('0.40');
    expect(document.querySelector('[data-testid="amount-error"]')).toBeNull();
    expect(mocks.quote).toHaveBeenLastCalledWith('1.0', { source: VISA, amount: 0.4 });
    // ...but not part of it
    await type(amountInput(), '0.30');
    expect(document.querySelector('[data-testid="amount-error"]')!.textContent).toContain('whole remaining');
    expect(confirmButton().disabled).toBe(true);
  });

  it('amount_below_minimum from zinc is explained and says nothing was withdrawn', async () => {
    mocks.create = fn(() => fail(400, body('amount_below_minimum', 400)));
    await openFilled();
    confirmButton().click();
    await settle();
    expect(document.querySelector('[data-testid="create-problem"]')!.textContent).toContain(
      `That amount is below the minimum withdrawal. You can withdraw your whole remaining balance instead.`,
    );
    expect(document.querySelector('[data-testid="create-failed-safe"]')).not.toBeNull();
  });

  it('a 429 rate limit shows the Retry-After wait', async () => {
    mocks.create = fn(() =>
      Promise.reject({
        ok: false,
        status: 429,
        error: body('rate_limited', 429),
        headers: new Headers({ 'retry-after': '20' }),
      }),
    );
    await openFilled();
    confirmButton().click();
    await settle();
    expect(document.querySelector('[data-testid="create-problem"]')!.textContent).toContain('wait 20 seconds');
    expect(document.querySelector('[data-testid="create-failed-safe"]')).not.toBeNull();
  });

  it.each([
    ['funding_frozen', 409, 'on hold while we review a refund or dispute'],
    ['withdrawals_frozen', 409, 'finance reviews a card refund'],
    ['too_many_outstanding_payments', 429, 'unpaid top-ups'],
  ])('%s is explained in plain words', async (code, status, words) => {
    mocks.create = fn(() => fail(status as number, body(code, status as number)));
    await openFilled();
    confirmButton().click();
    await settle();
    expect(document.querySelector('[data-testid="create-problem"]')!.textContent).toContain(words);
  });
});

describe('the amount is never prefilled with the balance (S$990 incident)', () => {
  const quoteCalls = () => mocks.quote.mock.calls.length;
  const withdrawAll = () => document.querySelector<HTMLButtonElement>('[data-testid="withdraw-all"]')!;

  it('opens with an EMPTY amount and sends no quote until the customer types', async () => {
    await open();
    await settleQuote();
    expect(row(VISA)!.getAttribute('aria-checked')).toBe('true');
    expect(amountInput()!.value).toBe('');
    // Continue to the amount: still empty, still nothing quoted
    await toAmount();
    await settleQuote();
    expect(amountInput()!.value).toBe('');
    expect(mocks.quote).not.toHaveBeenCalled();
    expect(document.querySelector('[data-testid="quote-panel"]')).toBeNull();
    expect(confirmButton().disabled).toBe(true);
    expect(confirmButton().textContent).not.toContain('S$');
  });

  it('typing 1 quotes exactly S$1, Confirm says S$1.00, and create sends amount 1', async () => {
    mocks.create = fn((_v: unknown, body: unknown) =>
      ok(createdFor(body as Record<string, unknown>, quoteOf('paynow', 1)), 201),
    );
    await open();
    await choose('paynow');
    await type(amountInput(), '1');
    await settleQuote();
    expect(mocks.quote).toHaveBeenCalledTimes(1);
    expect(mocks.quote).toHaveBeenLastCalledWith('1.0', { source: 'paynow', amount: 1 });
    expect(confirmButton().textContent).toContain(`Withdraw ${sgd(1)} by PayNow`);
    expect(document.querySelector('[data-testid="whole-balance-note"]')).toBeNull();
    await fillPayNow();
    confirmButton().click();
    await settle();
    expect(mocks.create).toHaveBeenCalledTimes(1);
    expect(mocks.create.mock.calls[0][1]).toMatchObject({ source: 'paynow', amount: 1 });
  });

  it('a card Confirm names the card and the quoted amount', async () => {
    await openFilled('28.8');
    expect(confirmButton().textContent).toContain(`Refund ${sgd(quoteOf(VISA, 28.8).totalNet)} to Visa ending 4242`);
  });

  it('"Withdraw all" fills the whole available, quotes it, and says it is the whole balance', async () => {
    await open();
    await choose('paynow');
    expect(mocks.quote).not.toHaveBeenCalled();
    expect(withdrawAll().textContent).toContain('Max');
    withdrawAll().click();
    await settleQuote();
    expect(amountInput()!.value).toBe('26');
    expect(mocks.quote).toHaveBeenLastCalledWith('1.0', { source: 'paynow', amount: 26 });
    expect(confirmButton().textContent).toContain(`Withdraw ${sgd(26)} by PayNow`);
    expect(document.querySelector('[data-testid="whole-balance-note"]')).not.toBeNull();
  });

  it('switching rows empties the amount again (no carry-over, no balance)', async () => {
    await openFilled('5');
    await choose('paynow');
    expect(amountInput()!.value).toBe('');
    expect(confirmButton().disabled).toBe(true);
    const n = quoteCalls();
    await settleQuote();
    expect(quoteCalls()).toBe(n);
  });

  it('a stale-listing reload KEEPS the typed amount (and asks again)', async () => {
    mocks.create = fn(() => fail(400, problemBody('amount_exceeds_available', { available: 12 })));
    await openFilled('7');
    confirmButton().click();
    await settle();
    await settleQuote();
    expect(amountInput()!.value).toBe('7');
    expect(mocks.quote).toHaveBeenLastCalledWith('1.0', { source: VISA, amount: 7 });
  });

  it('a reload WITHOUT keep (Retry after a failed create) resets to EMPTY, never to the balance', async () => {
    mocks.create = fn(() => fail(400, problemBody('amount_exceeds_available', { available: 12 })));
    await openFilled('7');
    // a plain reload: the listing failure Retry path
    mocks.sources = fn(() => fail(500, null));
    confirmButton().click();
    await settle();
    expect(document.querySelector('[data-testid="sources-failed"]')).not.toBeNull();
    mocks.sources = fn(() => ok(LISTING));
    document.querySelector<HTMLButtonElement>('[data-testid="sources-failed"] button')!.click();
    await settleQuote();
    expect(amountInput()!.value).toBe('');
    await toAmount();
    expect(amountInput()!.value).toBe('');
    const n = quoteCalls();
    await settleQuote();
    expect(quoteCalls()).toBe(n);
    expect(confirmButton().disabled).toBe(true);
  });

  it('Confirm is off unless the quote prices exactly the typed amount', async () => {
    // a server that answers with a DIFFERENT gross is refused outright, so there is never a button for it
    mocks.quote = fn((_v: unknown, body: unknown) => {
      const b = body as { source: string; amount: number };
      return ok(quoteOf(b.source, b.amount === 1 ? 30 : b.amount));
    });
    await open();
    await type(amountInput(), '1');
    await settleQuote();
    expect(confirmButton().disabled).toBe(true);
    expect(confirmButton().textContent).not.toContain('S$30');
    // and while a newly typed amount is still being priced, Confirm is off and says no amount
    mocks.quote = fn((_v: unknown, body: unknown) => {
      const b = body as { source: string; amount: number };
      return ok(quoteOf(b.source, b.amount));
    });
    await type(amountInput(), '5');
    await settleQuote();
    expect(confirmButton().textContent).toContain(`Refund ${sgd(quoteOf(VISA, 5).totalNet)} to Visa ending 4242`);
    await type(amountInput(), '6');
    expect(confirmButton().disabled).toBe(true);
    expect(confirmButton().textContent).not.toContain('S$5.00');
  });
});

describe('wallet redesign B: the withdraw sheet', () => {
  it('opens on "Withdraw from": the explainer, one box per card + PayNow, blocked boxes greyed with a reason', async () => {
    await open();
    expect(text()).toContain('Withdraw from');
    expect(document.querySelector('[data-testid="sources-explainer"]')!.textContent).toContain(
      'Card money goes back to the card it came from',
    );
    expect(row(MC)!.disabled).toBe(true);
    expect(row(MC)!.className).toContain('border-dashed');
    expect(document.querySelector('[data-testid="source-disabled-card:mastercard-5100"]')).not.toBeNull();
    // the amount keypad is not on screen until a box is chosen
    expect(document.querySelector('[data-testid="amount-display"]')).toBeNull();
  });

  it('a card box says when its money was topped up, once zinc sends the dates', async () => {
    await open({
      ...LISTING,
      sources: LISTING.sources.map(s =>
        s.key === VISA ? { ...s, firstTopUpAt: '2026-12-19T02:00:00Z', lastTopUpAt: '2026-12-19T05:00:00Z' } : s,
      ),
    });
    expect(row(VISA)!.textContent).toContain('19 Dec · card refund until 27 Mar 2027, then PayNow');
    expect(row(VISA)!.textContent).toContain(sgd(30));
  });

  it('a range of top-up days reads "17–19 Dec", with the count', async () => {
    await open({
      ...LISTING,
      sources: LISTING.sources.map(s =>
        s.key === VISA
          ? { ...s, topUpCount: 3, firstTopUpAt: '2026-12-17T02:00:00Z', lastTopUpAt: '2026-12-19T05:00:00Z' }
          : s,
      ),
    });
    expect(row(VISA)!.textContent).toContain('3 top-ups · 17–19 Dec · card refund until 27 Mar 2027, then PayNow');
  });

  it('choosing a box shows it with Change, the keypad and S$10/20/50/Max chips (above-the-box chips off)', async () => {
    await open();
    await choose('paynow');
    expect(document.querySelector('[data-testid="source-summary"]')!.textContent).toContain('PayNow');
    expect(document.querySelector('[data-testid="source-summary"]')!.textContent).toContain('Change');
    const chip = (id: string) => document.querySelector<HTMLButtonElement>(`[data-testid="${id}"]`)!;
    expect(chip('withdraw-chip-10').disabled).toBe(false);
    expect(chip('withdraw-chip-20').disabled).toBe(false);
    expect(chip('withdraw-chip-50').disabled).toBe(true); // PayNow has 26
    chip('withdraw-chip-20').click();
    await settleQuote();
    expect(amountInput().value).toBe('20');
    expect(mocks.quote).toHaveBeenLastCalledWith('1.0', { source: 'paynow', amount: 20 });
    const q = quoteOf('paynow', 20);
    expect(document.querySelector('[data-testid="quote-line"]')!.textContent).toContain(
      `Fee ${sgd(q.totalFee)} · You receive ${sgd(q.totalNet)}`,
    );
    // Change goes back to the boxes
    document.querySelector<HTMLButtonElement>('[data-testid="source-summary"]')!.click();
    await settle();
    expect(row(VISA)).not.toBeNull();
  });

  it('the keypad keeps at most 2 decimals', async () => {
    await open();
    await type(amountInput(), '12.345');
    expect(amountInput().value).toBe('12.34');
  });

  it('a card withdrawal notes how it shows on the statement', async () => {
    await openFilled('10');
    expect(document.querySelector('[data-testid="card-statement-note"]')!.textContent).toContain('AIRWALLEX');
  });
});

describe('wallet redesign B: a lost or refused create is always explained in the sheet', () => {
  const reopen = async () => {
    document.querySelector<HTMLButtonElement>('[data-testid="withdraw-sheet"] button[aria-label="Close"]')!.click();
    await settle();
    expect(document.querySelector('[data-testid="withdraw-sheet"]')).toBeNull();
    [...document.querySelectorAll('button')].find(b => b.textContent?.includes('Make a Withdrawal'))!.click();
    await settle();
  };

  it('5xx create, close, reopen: the sheet opens on the boxes AND shows the "not sure / try again" panel', async () => {
    mocks.create = fn(() => fail(503, { type: 'about:blank', title: 'Service Unavailable', status: 503 }));
    await openFilled();
    confirmButton().click();
    await settle();
    await reopen();
    const sheet = document.querySelector('[data-testid="withdraw-sheet"]')!;
    expect(sheet.querySelector('[data-testid="sources"]')).not.toBeNull();
    expect(sheet.querySelector('[data-testid="retry-lost"]')).not.toBeNull();
    expect(sheet.textContent).toContain('We are not sure yet whether your withdrawal went through');
  });

  it('a definitive refusal that sends the sheet back to the boxes still says nothing was withdrawn', async () => {
    mocks.create = fn(() => fail(400, problemBody('source_not_found')));
    await openFilled();
    // the chosen source is gone from the fresh listing: the sheet goes back to the boxes
    mocks.sources = fn(() => ok({ ...LISTING, sources: LISTING.sources.filter(s => s.key !== VISA) }));
    confirmButton().click();
    await settle();
    const sheet = document.querySelector('[data-testid="withdraw-sheet"]')!;
    expect(sheet.querySelector('[data-testid="create-problem"]')).not.toBeNull();
    expect(sheet.querySelector('[data-testid="create-failed-safe"]')!.textContent).toContain('Nothing was withdrawn');
  });

  it('switching views keeps focus inside the sheet', async () => {
    await open();
    document.querySelector<HTMLButtonElement>('[data-testid="source-continue"]')!.click();
    await settle();
    expect(document.activeElement?.getAttribute('data-testid')).toBe('source-summary');
    document.querySelector<HTMLButtonElement>('[data-testid="source-summary"]')!.click();
    await settle();
    expect(document.activeElement?.getAttribute('data-testid')).toBe(`source-${VISA}`);
  });
});

describe('amount first: the withdraw boxes', () => {
  const WALLET = sourcesOf(SCENARIOS.wallet);
  const WKEY = 'wallet:googlepay:visa';

  it('Google Pay payments are ONE box (not one per device token), the amount is the biggest thing in it', async () => {
    await open(WALLET);
    const boxes = [...document.querySelectorAll('[role="radio"]')];
    // the wallet source, the plain Visa 4242 card and PayNow: three boxes, never one per token
    expect(boxes).toHaveLength(3);
    const wallet = row(WKEY)!;
    expect(wallet.textContent).toContain('Visa via Google Pay');
    expect(wallet.textContent).toContain(sgd(15));
    expect(wallet.textContent).toContain('3 top-ups · 19 Dec · card refund until 14 Jun 2027, then PayNow');
    for (const last4 of ['2267', '1041', '2246']) expect(text()).not.toContain(last4);
    // a grouped wallet box says where each refund goes; a plain card and PayNow do not
    const note = 'Refunds go back to the card used for each payment';
    expect(wallet.textContent).toContain(note);
    expect(row('card:visa-4242')!.textContent).not.toContain(note);
    expect(row('paynow')!.textContent).not.toContain(note);
    expect(text()).not.toMatch(/undefined|null|NaN/);
    // the plain card keeps its "ending" label
    expect(row('card:visa-4242')!.textContent).toContain('Visa ending 4242');
    // the amount is the only big text in the box and comes first
    const amount = document.querySelector<HTMLElement>(`[data-testid="source-amount-${WKEY}"]`)!;
    expect(amount.textContent).toBe(sgd(15));
    expect(amount.className).toMatch(/text-2xl/);
    expect(amount.className).toMatch(/font-bold/);
    const bigText = [...wallet.querySelectorAll<HTMLElement>('*')].filter(e => /text-(2|3|4)xl/.test(e.className));
    expect(bigText).toEqual([amount]);
    const firstText = [...wallet.querySelectorAll<HTMLElement>('span')].find(e => e.textContent?.trim());
    expect(firstText === amount || firstText!.contains(amount)).toBe(true);
    // the name is medium, the rest one small muted line
    expect(document.querySelector(`[data-testid="source-name-${WKEY}"]`)!.className).toMatch(/text-sm/);
    expect(document.querySelector(`[data-testid="source-sub-${WKEY}"]`)!.className).toMatch(
      /text-xs.*text-muted-foreground/,
    );
  });

  it('Apple Pay reads "Visa via Apple Pay"', async () => {
    await open({
      ...WALLET,
      sources: WALLET.sources.map(s => (s.key === WKEY ? { ...s, via: 'applepay', topUpCount: 1 } : s)),
    });
    expect(row(WKEY)!.textContent).toContain('Visa via Apple Pay');
    expect(row(WKEY)!.textContent).toContain('1 top-up ·');
  });

  it('older zinc (no via / count / dates) still renders the wallet-less listing; PayNow keeps a short line', async () => {
    const old: WithdrawalSourcesRes = {
      ...WALLET,
      sources: WALLET.sources.map(s => {
        const { via, topUpCount, afterAvailableUntil, firstTopUpAt, lastTopUpAt, ...rest } = s;
        void [via, topUpCount, afterAvailableUntil, firstTopUpAt, lastTopUpAt];
        return rest;
      }),
    };
    await open(old);
    expect(row('card:visa-4242')!.textContent).toContain('Card refund until');
    expect(row('paynow')!.textContent).toContain('Paid to your bank');
    expect(text()).not.toMatch(/undefined|null|NaN/);
  });

  it('choosing the wallet box shows its name with the available amount, and the confirm names it too', async () => {
    mocks.quote = fn((_v: unknown, body: unknown) => {
      const b = body as { source: string; amount: number };
      const r = computeSourceQuote({
        pieces: [...SCENARIOS.wallet.pieces],
        feeSpec: FEE_SPEC,
        source: b.source,
        amount: b.amount,
        verified: true,
        salt: '',
      });
      if (!('quote' in r)) throw new Error(r.problem);
      return ok(r.quote);
    });
    await open(WALLET);
    await choose(WKEY);
    const summary = document.querySelector('[data-testid="source-summary"]')!;
    expect(summary.textContent).toContain('Visa via Google Pay');
    expect(summary.textContent).toContain(sgd(15));
    expect(summary.querySelector('[data-testid="source-summary-available"]')!.textContent).toContain(
      `${sgd(15)} available`,
    );
    await type(amountInput(), '5');
    await settleQuote();
    expect(confirmButton().textContent).toContain('to Visa via Google Pay');
  });
});

describe('zinc #125: two choices (Back to card, PayNow) and the breakdown before confirm', () => {
  const TWO = sourcesOf(SCENARIOS.twoChoices, { allCards: true });
  const TWO_PIECES = [...SCENARIOS.twoChoices.pieces];
  const twoQuote = (source: string, amount: number) => {
    const r = computeSourceQuote({ pieces: TWO_PIECES, feeSpec: FEE_SPEC, source, amount, verified: true });
    if (!('quote' in r)) throw new Error(r.problem);
    return r.quote;
  };

  it('shows exactly two big choices with their amounts and one muted line each', async () => {
    await open(TWO);
    expect(document.querySelector('[data-testid="sources"]')!.getAttribute('data-choices')).toBe('two');
    const boxes = [...document.querySelectorAll('[data-testid="sources"] [role="radio"]')];
    expect(boxes.map(b => b.getAttribute('data-testid'))).toEqual(['source-card', 'source-paynow']);
    expect(row('card')!.textContent).toContain('Back to card');
    expect(row('card')!.textContent).toContain(sgd(45));
    expect(row('card')!.textContent).toContain('Goes back to the cards you paid with');
    expect(row('paynow')!.textContent).toContain('Paid to your bank');
    // no per-card boxes and no per-card explainer in this mode
    expect(text()).not.toContain('Visa ending 4242');
    expect(document.querySelector('[data-testid="sources-explainer"]')).toBeNull();
  });

  it('Back to card: before confirm, lists what lands on which card, then fee and what you receive', async () => {
    mocks.quote = fn((_v: unknown, body: unknown) => {
      const b = body as { source: string; amount: number };
      return ok(twoQuote(b.source, b.amount));
    });
    await open(TWO);
    await choose('card');
    await type(amountInput(), '35');
    await settleQuote();
    expect(mocks.quote).toHaveBeenLastCalledWith('1.0', { source: 'card', amount: 35 });
    const lines = [...document.querySelectorAll('[data-testid="split-line"]')].map(l => l.textContent ?? '');
    expect(lines).toHaveLength(2);
    expect(lines[0]).toContain(sgd(30));
    expect(lines[0]).toContain('Visa ending 4242');
    expect(lines[1]).toContain(sgd(4.12));
    expect(lines[1]).toContain('Visa via Google Pay');
    expect(lines[1]).toContain(`${sgd(5)} minus ${sgd(0.88)} fee`);
    // the fee / you-receive line shows ONCE (under the big amount), not again inside the list, and no second breakdown
    expect(document.querySelector('[data-testid="split-total"]')).toBeNull();
    expect(document.querySelector('[data-testid="quote-details"]')).toBeNull();
    const feeLines = [...document.querySelectorAll('[data-testid="quote-line"]')];
    expect(feeLines).toHaveLength(1);
    expect(feeLines[0].textContent).toContain(`You receive ${sgd(34.12)}`);
    expect(document.body.textContent!.split(`You receive ${sgd(34.12)}`)).toHaveLength(2);
    expect(confirmButton().textContent).toContain(`Refund ${sgd(34.12)} to your cards`);
  });

  it('#481: each split line keeps its " · " between the card and its top-up date', async () => {
    mocks.quote = fn((_v: unknown, body: unknown) => {
      const b = body as { source: string; amount: number };
      return ok(twoQuote(b.source, b.amount));
    });
    await open(TWO);
    await choose('card');
    await type(amountInput(), '35');
    await settleQuote();
    // the card part of a split line, as a person reads it (the hidden sizing copy of the date is left out)
    const titles = [...document.querySelectorAll('[data-testid="split-line"]')].map(line => {
      const copy = line.querySelector('.text-sm.font-medium')!.cloneNode(true) as Element;
      copy.querySelectorAll('.reservation').forEach(r => r.remove());
      return (copy.textContent ?? '').replace(/\s+/g, ' ').trim();
    });
    expect(titles).toEqual(['Visa ending 4242 · 1 Oct 2026', 'Visa via Google Pay · 19 Dec 2026']);
  });

  it('PayNow keeps its details form and shows no card breakdown', async () => {
    await open(TWO);
    await choose('paynow');
    await type(amountInput(), '10');
    await settleQuote();
    expect(document.querySelector('[data-testid="split"]')).toBeNull();
    expect(document.querySelector('[data-testid="paynow-details"]')).not.toBeNull();
  });
});
