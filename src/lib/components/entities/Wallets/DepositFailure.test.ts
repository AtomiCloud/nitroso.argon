// @vitest-environment jsdom
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

vi.mock('svelte', async () => {
  const actual = await vi.importActual<typeof import('svelte')>('svelte');
  // @ts-expect-error svelte/internal ships no type declarations
  const client = (await import('svelte/internal')) as unknown as typeof import('svelte');
  return { ...actual, onMount: client.onMount, onDestroy: client.onDestroy };
});
vi.mock('$app/environment', () => ({ browser: true, dev: true, building: false, version: 'test' }));

vi.mock('$app/stores', async () => {
  const { readable } = await import('svelte/store');
  return { page: readable({ data: { locale: 'en' } }), navigating: readable(null), updated: readable(false) };
});
const { request } = vi.hoisted(() => ({ request: vi.fn() }));
vi.mock('../../../../store', async () => {
  const { writable } = await import('svelte/store');
  return { api: writable({ request }) };
});

import { tick } from 'svelte';
import { waitLocale } from 'svelte-i18n';
import { setLocale, type SupportedLocale } from '$lib/i18n';
import { failureReasons } from '$lib/api/deposit-failure';
import DepositFailure from './DepositFailure.svelte';

const id = '00000000-0000-0000-0000-000000000001';
let mounted: DepositFailure | undefined;
beforeAll(async () => {
  await waitLocale('en');
});
afterEach(async () => {
  mounted?.$destroy();
  document.body.innerHTML = '';
  request.mockReset();
  vi.useRealTimers();
  await setLocale('en');
});
async function mount(paymentId = id) {
  mounted = new DepositFailure({ target: document.body, props: { paymentId, walletId: 'w-1' } });
  await tick();
}
const text = () => document.body.textContent ?? '';
const reasons = {
  RiskBlocked: 'Our payment provider blocked this payment as a safety check.',
  BankDeclined: 'Your bank declined this payment.',
  AuthenticationFailed: 'The bank’s verification step didn’t finish.',
  Cancelled: 'The payment was cancelled.',
  Unknown: 'We couldn’t confirm this payment yet.',
};

describe('deposit failure', () => {
  it.each(failureReasons.filter(reason => reason !== 'Unknown'))(
    'explains %s with the next action and verified no-charge message',
    async reason => {
      request.mockResolvedValue({ data: { reason, nothingCharged: true } });
      await mount();
      await vi.waitFor(() => expect(text()).toContain(reasons[reason]));
      await vi.waitFor(() => expect(text()).toContain('Nothing was charged.'));
      expect(document.querySelector('[data-testid="failure-next"]')?.textContent?.trim()).toBeTruthy();
      expect(document.querySelector('a[href="/wallets/deposit"]')?.textContent).toContain('Try again');
      expect(document.querySelector('a[href="/wallets/w-1"]')?.textContent).toContain('Back to wallet');
      expect(request).toHaveBeenCalledWith(
        expect.objectContaining({
          path: `/api/v1.0/Payment/id/${id}/failure`,
          method: 'GET',
          secure: true,
        }),
      );
    },
  );

  it('shows the fallback immediately while lookup is pending, and keeps actions available', async () => {
    request.mockReturnValue(new Promise(() => {}));
    await mount();
    expect(text()).toContain(reasons.Unknown);
    expect(text()).not.toContain('Nothing was charged.');
    expect(document.querySelectorAll('a')).toHaveLength(1);
  });

  it('keeps the generic fallback when lookup fails', async () => {
    request.mockRejectedValue(new Error('provider text must not leak'));
    await mount();
    await vi.waitFor(() => expect(request).toHaveBeenCalled());
    expect(text()).toContain(reasons.Unknown);
    expect(text()).not.toContain('Nothing was charged.');
    expect(text()).not.toContain('provider text');
  });

  it('aborts a slow lookup after four seconds and keeps the usable fallback', async () => {
    vi.useFakeTimers();
    request.mockImplementation(
      ({ signal }: { signal: AbortSignal }) =>
        new Promise((_resolve, reject) => {
          signal.addEventListener('abort', () => reject(new Error('aborted')));
        }),
    );
    await mount();
    await vi.advanceTimersByTimeAsync(4000);
    expect(request.mock.calls[0][0].signal.aborted).toBe(true);
    expect(text()).toContain(reasons.Unknown);
    expect(text()).not.toContain('Nothing was charged.');
    expect(document.querySelectorAll('a')).toHaveLength(1);
  });

  it.each([
    {},
    { reason: 'raw provider text', nothingCharged: true },
    { reason: 'RiskBlocked', nothingCharged: 'true' },
  ])('rejects an unexpected server response %j', async data => {
    request.mockResolvedValue({ data });
    await mount();
    await vi.waitFor(() => expect(request).toHaveBeenCalled());
    expect(text()).toContain(reasons.Unknown);
    expect(text()).not.toContain('Nothing was charged.');
  });

  it('omits the no-charge claim when it is not verified', async () => {
    request.mockResolvedValue({ data: { reason: 'RiskBlocked', nothingCharged: false } });
    await mount();
    await vi.waitFor(() => expect(request).toHaveBeenCalled());
    expect(text()).not.toContain('Nothing was charged.');
    expect(text()).toContain(reasons.Unknown);
    expect(document.querySelector('a')?.textContent).toContain('Check my wallet');
    expect(document.querySelector('a[href="/wallets/deposit"]')).toBeNull();
  });

  it.each(['', 'not-an-id'])('does no lookup for missing or invalid payment id %s', async paymentId => {
    await mount(paymentId);
    expect(request).not.toHaveBeenCalled();
    expect(text()).toContain(reasons.Unknown);
  });

  it('ignores a stale result when navigating to a different failed payment', async () => {
    let resolveFirst!: (value: unknown) => void;
    request.mockReturnValueOnce(
      new Promise(resolve => {
        resolveFirst = resolve;
      }),
    );
    request.mockResolvedValue({ data: { reason: 'BankDeclined', nothingCharged: true } });
    await mount();
    mounted!.$set({ paymentId: '00000000-0000-0000-0000-000000000002' });
    await vi.waitFor(() => expect(text()).toContain(reasons.BankDeclined));
    resolveFirst({ data: { reason: 'RiskBlocked', nothingCharged: true } });
    await tick();
    expect(text()).toContain(reasons.BankDeclined);
    expect(text()).toContain('Nothing was charged.');
  });

  it.each(['zh', 'ms'] as SupportedLocale[])('translates every category and action in %s', async locale => {
    await waitLocale(locale);
    await setLocale(locale);
    for (const reason of failureReasons.filter(reason => reason !== 'Unknown')) {
      request.mockResolvedValue({ data: { reason, nothingCharged: true } });
      await mount();
      await vi.waitFor(() => expect(document.querySelector('[data-testid="nothing-charged"]')).not.toBeNull());
      expect(text()).not.toMatch(/wallets\.|Nothing was charged|Try again|What to do next/);
      expect(document.querySelector('[data-testid="failure-reason"]')?.textContent?.trim()).toBeTruthy();
      mounted!.$destroy();
      document.body.innerHTML = '';
    }
  });
  it.each([true, false])('Unknown with no-charge flag %s stays unverified and wallet-first', async nothingCharged => {
    request.mockResolvedValue({ data: { reason: 'Unknown', nothingCharged } });
    await mount();
    await vi.waitFor(() => expect(request).toHaveBeenCalled());
    expect(text()).toContain(reasons.Unknown);
    expect(text()).toContain('Check your wallet before paying again');
    expect(document.querySelector('a')?.textContent).toContain('Check my wallet');
    expect(document.querySelector('a[href="/wallets/deposit"]')).toBeNull();
    expect(text()).not.toContain('Nothing was charged.');
  });

  it('uses the customer home when no wallet id is available', async () => {
    request.mockRejectedValue(new Error('unavailable'));
    mounted = new DepositFailure({ target: document.body, props: { paymentId: id } });
    await tick();
    expect(document.querySelector('a')?.getAttribute('href')).toBe('/');
    expect(document.querySelector('a[href="/wallets"]')).toBeNull();
  });

  it.each(['en', 'zh', 'ms'] as SupportedLocale[])(
    'risk advice in %s never suggests changing the amount',
    async locale => {
      await setLocale(locale);
      request.mockResolvedValue({ data: { reason: 'RiskBlocked', nothingCharged: true } });
      await mount();
      await vi.waitFor(() => expect(document.querySelector('[data-testid="nothing-charged"]')).not.toBeNull());
      const next = document.querySelector('[data-testid="failure-next"]')?.textContent ?? '';
      expect(next).toContain('Google Pay');
      expect(next).toContain('PayNow');
      expect(next).not.toMatch(/larger amount|较大的金额|amaun yang lebih besar/);
    },
  );
  it.each([
    ['en', 'contact us', /few minutes/],
    ['zh', '联系我们', /几分钟/],
    ['ms', 'hubungi kami', /beberapa minit/],
  ] as const)(
    'uncertain guidance in %s avoids a timing promise and offers contact',
    async (locale, contact, timing) => {
      await setLocale(locale);
      request.mockRejectedValue(new Error('unverified'));
      await mount();
      await vi.waitFor(() => expect(request).toHaveBeenCalled());
      const next = document.querySelector('[data-testid="failure-next"]')?.textContent ?? '';
      expect(next).toContain(contact);
      expect(next).not.toMatch(timing);
      expect(document.querySelector('a[href="/wallets/deposit"]')).toBeNull();
    },
  );
});
