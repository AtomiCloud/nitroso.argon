// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('$app/stores', async () => {
  const { readable } = await import('svelte/store');
  return {
    page: readable({ data: { locale: 'en', user: { wallet: { id: 'w-1' }, principal: { id: 'u-1' } } } }),
    navigating: readable(null),
    updated: readable(false),
  };
});

// The payment call and the hosted checkout are spied on: the sheet must send
// exactly the same request as the old /wallets/deposit page did.
const { vPaymentCreate, getFee, redirectToCheckout, vPaymentLimitsList } = vi.hoisted(() => ({
  vPaymentLimitsList: vi.fn(),
  vPaymentCreate: vi.fn(),
  getFee: vi.fn(),
  redirectToCheckout: vi.fn(),
}));
vi.mock('../../../../store', async () => {
  const { writable } = await import('svelte/store');
  return { api: writable({ vPaymentCreate, vFeeDetail: getFee, vPaymentLimitsList }), problem: writable(null) };
});
const fees = vi.hoisted(() => ({ deposit: null as unknown, withdraw: null as unknown }));
vi.mock('$lib/api/fee', async () => {
  const real = await vi.importActual<typeof import('$lib/api/fee')>('$lib/api/fee');
  return {
    ...real,
    loadFee: vi.fn(async (_api: unknown, type: string) => (type === 'Deposit' ? fees.deposit : fees.withdraw)),
  };
});
vi.mock('airwallex-payment-elements', () => ({
  default: { loadAirwallex: vi.fn(), redirectToCheckout: (...a: unknown[]) => redirectToCheckout(...a) },
}));

vi.mock('svelte-sonner', () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn() } }));

import { tick } from 'svelte';
import { get } from 'svelte/store';
import { toast } from 'svelte-sonner';
import { resetServiceStatus, serviceStatus } from '$lib/api/service-status';
import { waitLocale } from 'svelte-i18n';
import TopUpSheet from './TopUpSheet.svelte';
import { config } from '../../../../config/client';

beforeAll(async () => {
  await waitLocale('en');
});

beforeEach(() => {
  vPaymentLimitsList.mockResolvedValue({ ok: true, status: 200, data: { minDepositAmount: 5, currency: 'SGD' } });
});

let mounted: { $destroy(): void } | null = null;
afterEach(() => {
  mounted?.$destroy();
  mounted = null;
  document.body.innerHTML = '';
  vi.clearAllMocks();
  vPaymentLimitsList.mockReset();
  fees.deposit = null;
  fees.withdraw = null;
  document.body.style.overflow = '';
});

async function open() {
  const target = document.createElement('div');
  document.body.appendChild(target);
  mounted = new TopUpSheet({ target, props: { open: true } });
  await tick();
  await tick();
}

const q = (sel: string) => document.querySelector(sel) as HTMLElement;
const key = (k: string) => q(`[data-key="${k}"]`);
const submit = () => q('[data-testid="topup-submit"]') as HTMLButtonElement;
const display = () => q('[data-testid="amount-display"] .sr-only').textContent;
async function tap(...keys: string[]) {
  for (const k of keys) {
    key(k).click();
    await tick();
  }
}

describe('Top up sheet', () => {
  it('opens empty, with the button disabled and the "any card…" line', async () => {
    await open();
    expect(display()).toBe('Top up amount: S$0');
    expect(submit().disabled).toBe(true);
    expect(submit().textContent?.trim()).toBe('Top up');
    expect(q('[data-testid="topup-pay-with"]').textContent).toBe(
      'Pay with any card, Google Pay, Apple Pay or PayNow on the next screen',
    );
    // no saved card / card picker in this sheet
    expect(document.body.textContent).not.toMatch(/Visa|Mastercard|••|ending/);
  });

  it('every keypad button has an accessible name and is a real button', async () => {
    await open();
    const keys = [...document.querySelectorAll('[data-key]')] as HTMLButtonElement[];
    expect(keys).toHaveLength(12);
    for (const b of keys) {
      expect(b.tagName).toBe('BUTTON');
      expect(b.getAttribute('aria-label') ?? b.textContent?.trim()).toBeTruthy();
    }
    expect(key('backspace').getAttribute('aria-label')).toBe('Delete last digit');
    expect(key('.').getAttribute('aria-label')).toBe('Decimal point');
  });

  it('keypad taps build the amount; the button states the exact amount', async () => {
    await open();
    await tap('2', '0', '.', '5');
    expect(display()).toBe('Top up amount: S$20.5');
    expect(submit().disabled).toBe(false);
    expect(submit().textContent?.trim()).toBe('Top up S$20.50');
    await tap('0', '9'); // third decimal ignored
    expect(display()).toBe('Top up amount: S$20.50');
  });

  it('the physical keyboard types too', async () => {
    await open();
    for (const k of ['1', '5', 'Backspace', '2']) {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: k }));
      await tick();
    }
    expect(display()).toBe('Top up amount: S$12');
  });

  it('chips set the amount and show as pressed', async () => {
    await open();
    await tap('7');
    q('[data-testid="topup-chip-50"]').click();
    await tick();
    expect(display()).toBe('Top up amount: S$50');
    expect(q('[data-testid="topup-chip-50"]').getAttribute('aria-pressed')).toBe('true');
    expect(submit().textContent?.trim()).toBe('Top up S$50.00');
  });

  it('below S$5 and above S$999.99 are refused with a clear line', async () => {
    await open();
    await tap('4');
    expect(submit().disabled).toBe(true);
    expect(q('[data-testid="topup-hint"]').textContent?.trim()).toBe('Minimum top up is S$5.00');
    await tap('backspace', '1', '0', '0', '0');
    expect(submit().disabled).toBe(true);
    expect(q('[data-testid="topup-hint"]').textContent?.trim()).toBe('Maximum top up is S$999.99');
    await tap('backspace');
    expect(submit().disabled).toBe(false);
  });

  it('pays with the same payment-intent call and Airwallex redirect as before', async () => {
    vPaymentCreate.mockResolvedValue({
      ok: true,
      status: 200,
      data: { id: 'p-1', externalReference: 'int_1', secret: 'sec_1' },
    });
    await open();
    await tap('2', '0');
    submit().click();
    await vi.waitFor(() => expect(redirectToCheckout).toHaveBeenCalled());
    expect(vPaymentCreate).toHaveBeenCalledWith('w-1', '1.0', { amount: 20, currency: 'SGD' }, { userId: 'u-1' });
    expect(redirectToCheckout).toHaveBeenCalledWith({
      env: 'prod',
      intent_id: 'int_1',
      client_secret: 'sec_1',
      currency: 'SGD',
      successUrl: `${config.baseUrl}/wallets/deposit/success`,
      failUrl: `${config.baseUrl}/wallets/deposit/failed?paymentId=p-1`,
      cancelUrl: `${config.baseUrl}/wallets/deposit/cancel`,
    });
  });

  it('a disabled (invalid) amount never calls the payment API', async () => {
    await open();
    await tap('3');
    submit().click();
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    await tick();
    expect(vPaymentCreate).not.toHaveBeenCalled();
  });
});

describe('Top up sheet: review fixes', () => {
  it('says "No fee" only once the deposit fee is known to be zero', async () => {
    await open();
    await tap('2', '0');
    // fee unknown (failed / loading): no promise about fees
    expect(q('[data-testid="topup-hint"]').textContent).not.toContain('No fee');
    mounted?.$destroy();
    document.body.innerHTML = '';
    fees.deposit = { percentage: 0, flatAmount: 0, cap: null };
    await open();
    await vi.waitFor(async () => {
      await tap('backspace', 'backspace', '2', '0');
      expect(q('[data-testid="topup-hint"]').textContent?.trim()).toBe('No fee · S$20.00 lands in your wallet');
    });
  });

  it('a double tap makes ONE payment intent, and the button stays busy while leaving for checkout', async () => {
    vPaymentCreate.mockResolvedValue({ ok: true, status: 200, data: { externalReference: 'int_1', secret: 'sec_1' } });
    await open();
    await tap('2', '0');
    submit().click();
    submit().click();
    await vi.waitFor(() => expect(redirectToCheckout).toHaveBeenCalled());
    await tick();
    expect(vPaymentCreate).toHaveBeenCalledTimes(1);
    expect(submit().disabled).toBe(true);
  });

  it('a failed payment intent gives the button back', async () => {
    vPaymentCreate.mockRejectedValue(new TypeError('Failed to fetch'));
    await open();
    await tap('2', '0');
    submit().click();
    await vi.waitFor(() => expect(submit().disabled).toBe(false));
    expect(redirectToCheckout).not.toHaveBeenCalled();
  });

  it('a 409 deposits_disabled shows the paused sentence and closes top-ups at once', async () => {
    resetServiceStatus();
    vi.mocked(toast.error).mockClear();
    vPaymentCreate.mockResolvedValue({
      ok: false,
      status: 409,
      data: null,
      error: {
        type: 'https://api.zinc.test/docs/nitroso/zinc/api/v1/deposits_disabled',
        title: 'Conflict',
        status: 409,
        detail: 'deposits_disabled',
      },
    });
    await open();
    await tap('2', '0');
    submit().click();
    await vi.waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith(
        'Top-ups are paused for now. Your balance and bookings are not affected.',
      ),
    );
    expect(get(serviceStatus).depositsEnabled).toBe(false);
    expect(get(serviceStatus).newBookingsEnabled).toBe(true);
    expect(redirectToCheckout).not.toHaveBeenCalled();
    resetServiceStatus();
  });

  it('Escape closes; the page scroll lock is undone, also if the sheet is destroyed while open', async () => {
    document.body.style.overflow = 'auto';
    await open();
    expect(document.body.style.overflow).toBe('hidden');
    const closed = vi.fn();
    (mounted as unknown as { $on(e: string, f: () => void): void }).$on('close', closed);
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(closed).toHaveBeenCalled();
    mounted?.$destroy();
    mounted = null;
    expect(document.body.style.overflow).toBe('auto');
  });
});

describe('Top up sheet: fee lines', () => {
  it('with a deposit fee too, the withdrawal line says "also" (never "withdrawals only")', async () => {
    fees.deposit = { percentage: 1, flatAmount: 0, cap: null };
    fees.withdraw = { percentage: 4, flatAmount: 0, cap: null };
    await open();
    await vi.waitFor(() => expect(document.body.textContent).toContain('fee also applies to withdrawals'));
    expect(document.body.textContent).not.toContain('withdrawals only');
  });

  it('with free deposits, the withdrawal line says "withdrawals only"', async () => {
    fees.deposit = { percentage: 0, flatAmount: 0, cap: null };
    fees.withdraw = { percentage: 4, flatAmount: 0, cap: null };
    await open();
    await vi.waitFor(() => expect(document.body.textContent).toContain('fee applies to withdrawals only'));
  });
});

// zinc Payment:MinDepositAmount via GET Payment/limits: S$5 on production, S$1 on staging
describe('Top up sheet: server minimum', () => {
  const limits = (min: number) =>
    vPaymentLimitsList.mockResolvedValue({ ok: true, status: 200, data: { minDepositAmount: min, currency: 'SGD' } });
  const chipIds = () =>
    [...document.querySelectorAll('[data-testid^="topup-chip-"]')].map(e => e.getAttribute('data-testid'));

  it('min S$1 (staging): cheap chips, S$1 accepted, 0.99 refused naming S$1.00', async () => {
    limits(1);
    vPaymentCreate.mockResolvedValue({ ok: true, status: 200, data: { externalReference: 'int_1', secret: 'sec_1' } });
    await open();
    await vi.waitFor(() =>
      expect(chipIds()).toEqual(['topup-chip-1', 'topup-chip-2', 'topup-chip-5', 'topup-chip-10']),
    );
    expect(vPaymentLimitsList).toHaveBeenCalledWith('1.0');
    expect(q('[data-testid="topup-hint"]').textContent?.trim()).toBe('Minimum S$1.00');
    await tap('0', '.', '9', '9');
    expect(submit().disabled).toBe(true);
    expect(q('[data-testid="topup-hint"]').textContent?.trim()).toBe('Minimum top up is S$1.00');
    q('[data-testid="topup-chip-1"]').click();
    await tick();
    expect(submit().disabled).toBe(false);
    expect(submit().textContent?.trim()).toBe('Top up S$1.00');
    submit().click();
    await vi.waitFor(() => expect(redirectToCheckout).toHaveBeenCalled());
    expect(vPaymentCreate).toHaveBeenCalledWith('w-1', '1.0', { amount: 1, currency: 'SGD' }, { userId: 'u-1' });
    expect(redirectToCheckout).toHaveBeenCalledWith(expect.objectContaining({ methods: ['pay_now'] }));
    expect(q('[data-testid="topup-method-minimums"]').textContent?.trim()).toBe(
      'Cards from S$5.00. Under S$5.00, pay by PayNow.',
    );
  });

  it('min S$5 (production): the usual chips and S$5 minimum', async () => {
    limits(5);
    await open();
    await vi.waitFor(() => expect(vPaymentLimitsList).toHaveBeenCalled());
    await tick();
    expect(chipIds()).toEqual(['topup-chip-10', 'topup-chip-20', 'topup-chip-50', 'topup-chip-100']);
    await tap('4');
    expect(submit().disabled).toBe(true);
    expect(q('[data-testid="topup-hint"]').textContent?.trim()).toBe('Minimum top up is S$5.00');
  });

  it('an older zinc (no limits endpoint) keeps the S$5 default', async () => {
    vPaymentLimitsList.mockRejectedValue({ ok: false, status: 404 });
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    await open();
    await vi.waitFor(() => expect(vPaymentLimitsList).toHaveBeenCalled());
    await tick();
    expect(chipIds()).toEqual(['topup-chip-10', 'topup-chip-20', 'topup-chip-50', 'topup-chip-100']);
    await tap('1');
    expect(submit().disabled).toBe(true);
    expect(q('[data-testid="topup-hint"]').textContent?.trim()).toBe('Minimum top up is S$5.00');
    warn.mockRestore();
  });
});

describe('Top up sheet: method minimums', () => {
  async function staging(card = 5, payNow = 1) {
    vPaymentLimitsList.mockResolvedValue({
      ok: true,
      status: 200,
      data: { minDepositAmount: 1, minDepositAmountCard: card, minDepositAmountPayNow: payNow, currency: 'SGD' },
    });
    vPaymentCreate.mockResolvedValue({ ok: true, status: 200, data: { externalReference: 'int_1', secret: 'sec_1' } });
    await open();
    await vi.waitFor(() => expect(q('[data-testid="topup-chip-1"]')).not.toBeNull());
  }

  it.each(['1', '2', '4.99'])('S$%s offers only PayNow at hosted checkout', async amount => {
    await staging();
    expect(q('[data-testid="topup-method-minimums"]').textContent?.trim()).toBe(
      'Cards from S$5.00. Under S$5.00, pay by PayNow.',
    );
    await tap(...amount.split(''));
    expect(submit().disabled).toBe(false);
    expect(q('[data-testid="topup-pay-with"]').textContent?.trim()).toBe('Pay by PayNow on the next screen');
    submit().click();
    await vi.waitFor(() => expect(redirectToCheckout).toHaveBeenCalled());
    expect(redirectToCheckout).toHaveBeenCalledWith(expect.objectContaining({ methods: ['pay_now'] }));
  });

  it.each(['5', '5.01', '10'])('S$%s leaves enabled merchant methods and ordering unchanged', async amount => {
    await staging();
    await tap(...amount.split(''));
    expect(q('[data-testid="topup-pay-with"]').textContent?.trim()).toContain('any card');
    submit().click();
    await vi.waitFor(() => expect(redirectToCheckout).toHaveBeenCalled());
    expect(redirectToCheckout.mock.calls[0][0]).not.toHaveProperty('methods');
  });

  it('an older zinc with a higher hard minimum keeps that minimum for cards', async () => {
    vPaymentLimitsList.mockResolvedValue({ ok: true, status: 200, data: { minDepositAmount: 10, currency: 'SGD' } });
    vPaymentCreate.mockResolvedValue({ ok: true, status: 200, data: { externalReference: 'int_1', secret: 'sec_1' } });
    await open();
    await vi.waitFor(() => expect(q('[data-testid="topup-hint"]').textContent).toContain('S$10.00'));
    await tap('5');
    expect(submit().disabled).toBe(true);
    await tap('backspace', '1', '0');
    expect(submit().disabled).toBe(false);
    submit().click();
    await vi.waitFor(() => expect(redirectToCheckout).toHaveBeenCalled());
    expect(redirectToCheckout.mock.calls[0][0]).not.toHaveProperty('methods');
  });

  it('changing S$5 back to S$4.99 removes the card options again', async () => {
    await staging();
    await tap('5');
    expect(q('[data-testid="topup-pay-with"]').textContent?.trim()).toContain('any card');
    await tap('backspace', '4', '.', '9', '9');
    submit().click();
    await vi.waitFor(() => expect(redirectToCheckout).toHaveBeenCalled());
    expect(redirectToCheckout).toHaveBeenCalledWith(expect.objectContaining({ methods: ['pay_now'] }));
  });

  it('below the PayNow minimum cannot create an intent by tap or Enter', async () => {
    await staging();
    await tap('0', '.', '9', '9');
    expect(submit().disabled).toBe(true);
    submit().click();
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    await tick();
    expect(vPaymentCreate).not.toHaveBeenCalled();
  });

  it('a higher PayNow minimum leaves only card methods below that minimum', async () => {
    await staging(1, 5);
    await tap('1');
    expect(q('[data-testid="topup-pay-with"]').textContent?.trim()).toBe(
      'Pay with a card, Google Pay or Apple Pay on the next screen',
    );
    expect(q('[data-testid="topup-method-minimums"]').textContent?.trim()).toBe(
      'PayNow from S$5.00. Under S$5.00, pay by card.',
    );
    submit().click();
    await vi.waitFor(() => expect(redirectToCheckout).toHaveBeenCalled());
    expect(redirectToCheckout).toHaveBeenCalledWith(
      expect.objectContaining({ methods: ['card', 'googlepay', 'applepay'] }),
    );
  });

  it('method minimums cannot advertise amounts below the hard server minimum', async () => {
    vPaymentLimitsList.mockResolvedValue({
      ok: true,
      status: 200,
      data: { minDepositAmount: 5, minDepositAmountCard: 1, minDepositAmountPayNow: 1, currency: 'SGD' },
    });
    await open();
    await vi.waitFor(() => expect(vPaymentLimitsList).toHaveBeenCalled());
    await tick();
    await tap('1');
    expect(submit().disabled).toBe(true);
    expect(q('[data-testid="topup-hint"]').textContent).toContain('S$5.00');
    expect(q('[data-testid="topup-method-minimums"]')).toBeNull();
  });
});
