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
import { isKeypadInput, keypadInput, tapKeypad } from '../Wallets/keypad/keypad-test-utils';
import type { RefundablePoolRes, WithdrawalSettingsRes } from '$lib/api/core/data-contracts';

const mocks = vi.hoisted(() => ({
  settings: null as unknown,
  pool: null as unknown,
  poolReads: 0,
  fee: { percentage: 0, flatAmount: 0, cap: null } as unknown,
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
      vFeeDetail: () => ok(mocks.fee),
      vWithdrawalSettingsCurrentDetail: () => ok(mocks.settings),
      vWithdrawalRefundableDetail: () => {
        mocks.poolReads++;
        return ok(mocks.pool);
      },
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
  const b = document.querySelector<HTMLButtonElement>('[data-testid="legacy-confirm"]');
  expect(b).toBeTruthy();
  return b!;
}

async function type(input: HTMLInputElement | null, value: string) {
  expect(input).toBeTruthy();
  if (isKeypadInput(input)) {
    tapKeypad(value);
    await settle();
    return;
  }
  input!.value = value;
  input!.dispatchEvent(new Event('input', { bubbles: true }));
  await settle();
}

const amountInput = () => keypadInput();
const payNowInput = () => document.querySelector<HTMLInputElement>('input[placeholder="8-digit PayNow mobile number"]');
const PAYEE_LABEL = 'Full legal name (as on your bank account)';
const PAYEE_HINT =
  'Use the exact name on the bank account linked to this PayNow number. A wrong name can make the payout fail.';
/** the legal-name input, found through its visible label (null when not rendered) */
function payeeInput(): HTMLInputElement | null {
  const label = [...document.querySelectorAll('label')].find(l => l.textContent?.trim() === PAYEE_LABEL);
  return label ? (document.getElementById(label.htmlFor) as HTMLInputElement | null) : null;
}

beforeAll(async () => {
  await waitLocale('en');
});

beforeEach(() => {
  mocks.fee = { percentage: 0, flatAmount: 0, cap: null };
  mocks.poolReads = 0;
  mocks.create = vi.fn((..._a: unknown[]) => ok({ id: 'w1' }));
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
    // the legal name is still missing
    expect(requestButton().disabled).toBe(true);
    await type(payeeInput(), '  Tan   Ah Kow ');

    // validated with the PayNow schema, not the card schema capped at pool 0
    expect(document.body.textContent).not.toContain('Amount must be within what is refundable to your cards');
    expect(requestButton().disabled).toBe(false);

    requestButton().click();
    await settle();
    expect(mocks.create).toHaveBeenCalledWith('u1', '1.0', {
      amount: 25,
      payNowNumber: '91234567',
      payeeName: 'Tan Ah Kow',
      method: 'PayNow',
    });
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
    expect(requestButton().disabled).toBe(true);
    await type(payeeInput(), 'Tan Ah Kow');
    expect(requestButton().disabled).toBe(false);
  });
});

// zinc #145: classic PayNow under FallbackOnly takes only what the cards cannot take (payNowRoom)
describe('CreateWithdrawal — PayNow room rule (zinc #145)', () => {
  const note = () => document.querySelector('[data-testid="paynow-room-note"]');
  const useBtn = () => document.querySelector<HTMLButtonElement>('[data-testid="paynow-room-use"]');
  const amountText = () => document.querySelector<HTMLElement>('[data-testid="amount-display"]')?.dataset.value ?? '';

  it('card 100 + PayNow 5: 5 opens PayNow, 101 keeps it locked and says why', async () => {
    await openDialog({ pool: 100, windowDays: 90, payNowRoom: 5, refundRejectedByCard: 0 });
    await type(amountInput(), '5');
    expect(radio('PayNow').disabled).toBe(false);
    expect(note()).toBeNull();
    // 50: above the room, within the pool
    await type(amountInput(), '50');
    expect(radio('PayNow').disabled).toBe(true);
    expect(note()?.textContent).toContain(
      'Up to S$5.00 can go by PayNow. The rest can only go back to the card(s) you paid with.',
    );
    expect(radio('PayNow').textContent).toContain('Up to S$5.00 can go by PayNow');
  });

  it('the set-amount button fills the room, selects PayNow, and removes the note', async () => {
    await openDialog({ pool: 100, windowDays: 90, payNowRoom: 5 });
    await type(amountInput(), '50');
    expect(useBtn()).toBeTruthy();
    expect(useBtn()!.textContent).toContain('Withdraw S$5.00 by PayNow');
    useBtn()!.click();
    await settle();
    expect(radio('PayNow').getAttribute('aria-checked')).toBe('true');
    expect(note()).toBeNull();
    expect(amountText()).toBe('5.00');
    await type(payNowInput(), '91234567');
    await type(payeeInput(), 'Tan Ah Kow');
    expect(requestButton().disabled).toBe(false);
    requestButton().click();
    await settle();
    expect(mocks.create).toHaveBeenCalledWith('u1', '1.0', {
      amount: 5,
      payNowNumber: '91234567',
      payeeName: 'Tan Ah Kow',
      method: 'PayNow',
    });
  });

  it('raising the amount above the room while PayNow is selected flips back to card with the room wording', async () => {
    await openDialog({ pool: 100, windowDays: 90, payNowRoom: 5 });
    await type(amountInput(), '5');
    radio('PayNow').click();
    await settle();
    expect(radio('PayNow').getAttribute('aria-checked')).toBe('true');
    await type(amountInput(), '50');
    expect(radio('Refund to card').getAttribute('aria-checked')).toBe('true');
    expect(mocks.toastInfo).toHaveBeenCalledWith(expect.stringContaining("PayNow can't take that amount"));
  });

  it('room 0: PayNow stays locked with a plain "card only" note and no set-amount button', async () => {
    await openDialog({ pool: 100, windowDays: 90, payNowRoom: 0 });
    await type(amountInput(), '50');
    expect(radio('PayNow').disabled).toBe(true);
    expect(note()?.textContent).toContain('None of this balance can go by PayNow');
    expect(useBtn()).toBeNull();
  });

  it('money a card refused widens the ceiling', async () => {
    await openDialog({ pool: 100, windowDays: 90, payNowRoom: 5, refundRejectedByCard: 30 });
    await type(amountInput(), '30');
    expect(radio('PayNow').disabled).toBe(false);
    expect(note()).toBeNull();
  });

  it('after a PayNow withdrawal the pool and room are read again when the sheet reopens', async () => {
    await openDialog({ pool: 100, windowDays: 90, payNowRoom: 5 });
    expect(mocks.poolReads).toBe(1);
    await type(amountInput(), '5');
    radio('PayNow').click();
    await settle();
    await type(payNowInput(), '91234567');
    await type(payeeInput(), 'Tan Ah Kow');
    requestButton().click();
    await settle();
    expect(mocks.create).toHaveBeenCalledTimes(1);
    // the room was used up: zinc now answers 0
    mocks.pool = { pool: 100, windowDays: 90, payNowRoom: 0 };
    component!.$set({ open: true });
    await settle();
    expect(mocks.poolReads).toBe(2);
    await type(amountInput(), '5');
    expect(radio('PayNow').disabled).toBe(true);
  });

  it('old zinc (no payNowRoom): the old rule and no room note', async () => {
    await openDialog({ pool: 40, windowDays: 90 });
    await type(amountInput(), '30');
    expect(radio('PayNow').disabled).toBe(true);
    expect(note()).toBeNull();
    expect(radio('PayNow').textContent).toContain("Available when card refund can't cover your amount");
    await type(amountInput(), '50');
    expect(radio('PayNow').disabled).toBe(false);
    expect(note()).toBeNull();
  });
});

describe('CreateWithdrawal — PayNow full legal name', () => {
  it('shows the name field with its hint under the PayNow number, and requires it', async () => {
    await openDialog({ pool: 0, windowDays: 90 });
    const name = payeeInput();
    expect(name, 'name field rendered for PayNow').toBeTruthy();
    // placed right after the PayNow number
    expect(payNowInput()!.compareDocumentPosition(name!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(document.body.textContent).toContain(PAYEE_HINT);
    expect(document.getElementById(name!.getAttribute('aria-describedby')!)?.textContent?.trim()).toBe(PAYEE_HINT);

    await type(amountInput(), '25');
    await type(payNowInput(), '91234567');
    await type(name, 'Tan');
    expect(requestButton().disabled).toBe(false);

    // cleared again: Request goes back off and the field says why
    await type(name, '   ');
    expect(requestButton().disabled).toBe(true);
    expect(document.body.textContent).toContain('Enter your full legal name.');
    expect(name!.getAttribute('aria-invalid')).toBe('true');
  });

  it("rejects characters outside letters, spaces and . , ' -", async () => {
    await openDialog({ pool: 0, windowDays: 90 });
    await type(amountInput(), '25');
    await type(payNowInput(), '91234567');
    await type(payeeInput(), 'Tan & Co (Pte)');
    expect(requestButton().disabled).toBe(true);
    expect(document.body.textContent).toContain("Use only letters, spaces and . , ' -");

    await type(payeeInput(), "Nur Aisyah binti Ahmad-O'Neil, Jr.");
    expect(requestButton().disabled).toBe(false);
    expect(payeeInput()!.getAttribute('aria-invalid')).toBe('false');
  });

  it('card refund hides the name field and never sends a payeeName', async () => {
    await openDialog({ pool: 40, windowDays: 90 });
    expect(radio('Refund to card').getAttribute('aria-checked')).toBe('true');
    expect(payeeInput()).toBeNull();
    expect(document.body.textContent).not.toContain(PAYEE_LABEL);

    await type(amountInput(), '30');
    expect(requestButton().disabled).toBe(false);
    requestButton().click();
    await settle();
    expect(mocks.create).toHaveBeenCalledTimes(1);
    const body = mocks.create.mock.calls[0][2] as Record<string, unknown>;
    expect(body).toEqual({ amount: 30, method: 'CardRefund' });
    expect('payeeName' in body).toBe(false);
  });

  it('a name typed for PayNow is not sent after switching back to card', async () => {
    await openDialog({ pool: 40, windowDays: 90 });
    await type(amountInput(), '80');
    radio('PayNow').click();
    await settle();
    await type(payNowInput(), '91234567');
    await type(payeeInput(), 'Tan Ah Kow');
    radio('Refund to card').click();
    await settle();
    await type(amountInput(), '20');
    expect(payeeInput()).toBeNull();

    requestButton().click();
    await settle();
    expect(mocks.create).toHaveBeenCalledWith('u1', '1.0', { amount: 20, method: 'CardRefund' });
    expect('payeeName' in (mocks.create.mock.calls[0][2] as object)).toBe(false);
  });
});

describe('CreateWithdrawal — minimum withdrawal (zinc #107)', () => {
  it('shows the minimum, refuses a smaller amount, but lets the whole usable balance through', async () => {
    await openDialog({ pool: 100, windowDays: 90 });
    expect(document.querySelector('[data-testid="minimum-hint"]')!.textContent).toContain('Minimum S$1.00');
    expect(document.querySelector('[data-testid="minimum-hint"]')!.textContent).toContain('whole remaining balance');

    await type(amountInput(), '0.50');
    expect(document.body.textContent).toContain('The minimum is S$1.00, or withdraw your whole remaining balance');
    expect(requestButton().disabled).toBe(true);

    await type(amountInput(), '1');
    expect(document.body.textContent).not.toContain('The minimum is S$1.00');
    expect(requestButton().disabled).toBe(false);
  });
});

describe('wallet redesign B: legacy withdraw sheet (zinc pieces off)', () => {
  it('opens as the B sheet with the keypad; the one button states the exact action', async () => {
    await openDialog({ pool: 50, windowDays: 90 });
    expect(document.querySelector('[data-testid="withdraw-sheet"]')).not.toBeNull();
    expect(document.querySelector('[data-key="backspace"]')).not.toBeNull();
    expect(requestButton().textContent?.trim()).toBe('Withdraw');
    await type(amountInput(), '20');
    expect(requestButton().disabled).toBe(false);
    expect(requestButton().textContent?.trim()).toBe('Refund S$20.00 to your card');
  });

  it('with a 4% fee the button names the typed amount as a withdrawal and the line says what arrives', async () => {
    mocks.fee = { percentage: 4, flatAmount: 0, cap: null };
    await openDialog({ pool: 50, windowDays: 90 });
    await type(amountInput(), '20');
    expect(requestButton().textContent?.trim()).toBe('Withdraw S$20.00 to your card');
    expect(document.querySelector('[data-testid="legacy-fee-line"]')!.textContent).toContain(
      'You receive S$19.20 after the 4% fee',
    );
  });

  it('Max fills what the card refund can take (within the pool)', async () => {
    await openDialog({ pool: 50, windowDays: 90 });
    document.querySelector<HTMLButtonElement>('[data-testid="withdraw-all"]')!.click();
    await settle();
    expect(amountInput().value).toBe('50');
  });
});
