// @vitest-environment jsdom
/**
 * Component-level tests for the create-withdrawal dialog. The pure helpers in
 * withdrawal.ts are covered by withdrawal.test.ts; these mount the real
 * Svelte component so the ORDER of its `$:` statements is exercised too —
 * a method flip (reconcile) must rebuild the validation schema in the same
 * tick, or the dialog validates against the previous method's schema.
 */
import { describe, it, expect, beforeAll, beforeEach, afterEach, vi, type Mock } from 'vitest';
import { tick } from 'svelte';
import { waitLocale } from 'svelte-i18n';
import type { RefundablePoolRes, WithdrawalSettingsRes } from '$lib/api/core/data-contracts';

const mocks = vi.hoisted(() => ({
  settings: null as unknown,
  pool: null as unknown,
  create: null as unknown as Mock<unknown[], Promise<unknown>>,
  toastInfo: null as unknown as Mock<unknown[], void>,
}));

const ok = <T>(data: T) => Promise.resolve({ ok: true, data } as unknown);

vi.mock('$app/stores', async () => {
  const { readable } = await import('svelte/store');
  return { page: readable({ data: { locale: 'en' } }) };
});

vi.mock('$app/navigation', () => ({ invalidateAll: vi.fn() }));

vi.mock('svelte-sonner', () => ({
  toast: {
    info: (...a: unknown[]) => mocks.toastInfo(...a),
    error: vi.fn(),
  },
}));

vi.mock('../../../../store', async () => {
  const { readable } = await import('svelte/store');
  return {
    api: readable({
      vFeeDetail: () => ok({ percentage: 0, flatAmount: 0, cap: null }),
      vWithdrawalSettingsCurrentDetail: () => ok(mocks.settings),
      vWithdrawalRefundableDetail: () => ok(mocks.pool),
      vWithdrawalCreate: (...a: unknown[]) => mocks.create(...a),
    }),
  };
});

// imported after the mocks are registered
const { default: CreateWithdrawal } = await import('./CreateWithdrawal.svelte');

const FALLBACK: WithdrawalSettingsRes = { cardRefundEnabled: true, payNowMode: 'FallbackOnly', sweepEnabled: false };

let component: InstanceType<typeof CreateWithdrawal> | null = null;

async function settle() {
  for (let i = 0; i < 5; i++) {
    await new Promise(r => setTimeout(r, 0));
    await tick();
  }
}

async function openDialog(pool: RefundablePoolRes, settings: WithdrawalSettingsRes = FALLBACK) {
  mocks.settings = settings;
  mocks.pool = pool;
  component = new CreateWithdrawal({
    target: document.body,
    props: { userId: 'u1', wallet: { usable: 100 } as never },
  });
  const trigger = [...document.querySelectorAll('button')].find(b => b.textContent?.includes('Make a Withdrawal'));
  expect(trigger).toBeTruthy();
  trigger!.click();
  await settle();
}

function radio(name: 'Refund to card' | 'PayNow'): HTMLButtonElement {
  const r = [...document.querySelectorAll<HTMLButtonElement>('button[role="radio"]')].find(
    b => b.querySelector('span')?.textContent?.trim() === name,
  );
  expect(r, `radio ${name}`).toBeTruthy();
  return r!;
}

function requestButton(): HTMLButtonElement {
  const b = [...document.querySelectorAll<HTMLButtonElement>('button')].find(x =>
    x.textContent?.includes('Request Withdrawal'),
  );
  expect(b).toBeTruthy();
  return b!;
}

async function type(input: HTMLInputElement | null, value: string) {
  expect(input).toBeTruthy();
  input!.value = value;
  input!.dispatchEvent(new Event('input', { bubbles: true }));
  await settle();
}

const amountInput = () => document.querySelector<HTMLInputElement>('input[inputmode="numeric"]');
const payNowInput = () => document.querySelector<HTMLInputElement>('input[placeholder="8-digit PayNow mobile number"]');

beforeAll(async () => {
  await waitLocale('en');
});

beforeEach(() => {
  mocks.create = vi.fn((..._a: unknown[]) => ok({}));
  mocks.toastInfo = vi.fn((..._a: unknown[]) => undefined);
});

afterEach(() => {
  component?.$destroy();
  component = null;
  document.body.innerHTML = '';
});

describe('CreateWithdrawal — no refundable card money (pool 0)', () => {
  it('selects PayNow, greys out card, and enables Request once amount + PayNow number are valid', async () => {
    await openDialog({ pool: 0, windowDays: 90 });

    expect(radio('PayNow').getAttribute('aria-checked')).toBe('true');
    expect(radio('PayNow').disabled).toBe(false);
    expect(radio('Refund to card').disabled).toBe(true);
    expect(radio('Refund to card').getAttribute('aria-checked')).toBe('false');
    expect(radio('Refund to card').textContent).toContain('No refundable card payments in the last 90 days');
    expect(requestButton().disabled).toBe(true);

    await type(amountInput(), '25');
    await type(payNowInput(), '91234567');

    // validated with the PayNow schema, not the card schema capped at pool 0
    expect(document.body.textContent).not.toContain('Amount must be within what is refundable to your cards');
    expect(requestButton().disabled).toBe(false);

    requestButton().click();
    await settle();
    expect(mocks.create).toHaveBeenCalledWith('u1', '1.0', { amount: 25, payNowNumber: '91234567', method: 'PayNow' });
  });
});

describe('CreateWithdrawal — refundable card money available (pool > 0)', () => {
  it('keeps card as the default with PayNow locked while the amount fits', async () => {
    await openDialog({ pool: 40, windowDays: 90 });
    expect(radio('Refund to card').getAttribute('aria-checked')).toBe('true');
    expect(radio('PayNow').disabled).toBe(true);
    await type(amountInput(), '30');
    expect(requestButton().disabled).toBe(false);
  });

  it('unlocks PayNow above the pool without switching the user off card', async () => {
    await openDialog({ pool: 40, windowDays: 90 });
    await type(amountInput(), '80');
    expect(radio('PayNow').disabled).toBe(false);
    expect(radio('Refund to card').getAttribute('aria-checked')).toBe('true');
    // card can't cover 80, so Request stays off until PayNow is picked
    expect(requestButton().disabled).toBe(true);
  });

  it('flipping PayNow back to card (amount lowered) validates with the card schema', async () => {
    await openDialog({ pool: 40, windowDays: 90 });
    await type(amountInput(), '80');
    radio('PayNow').click();
    await settle();
    expect(radio('PayNow').getAttribute('aria-checked')).toBe('true');
    // PayNow number left empty on purpose: a stale PayNow schema would still
    // demand it after the flip and keep Request disabled
    await type(amountInput(), '20');

    expect(radio('Refund to card').getAttribute('aria-checked')).toBe('true');
    expect(mocks.toastInfo).toHaveBeenCalledTimes(1);
    expect(requestButton().disabled).toBe(false);

    requestButton().click();
    await settle();
    expect(mocks.create).toHaveBeenCalledWith('u1', '1.0', { amount: 20, method: 'CardRefund' });
  });

  it('policy-disabled card moves to PayNow and validates with the PayNow schema', async () => {
    await openDialog({ pool: 40, windowDays: 90 }, { ...FALLBACK, cardRefundEnabled: false, payNowMode: 'Enabled' });
    expect(radio('PayNow').getAttribute('aria-checked')).toBe('true');
    await type(amountInput(), '20');
    // PayNow schema: the number is required, so Request waits for it
    expect(requestButton().disabled).toBe(true);
    await type(payNowInput(), '91234567');
    expect(requestButton().disabled).toBe(false);
  });
});
