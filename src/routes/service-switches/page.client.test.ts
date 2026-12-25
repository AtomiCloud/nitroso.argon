// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { waitLocale } from 'svelte-i18n';
import { tick } from 'svelte';
import type { ServiceSwitchesAdminRes, ServiceSwitchStateRes } from '$lib/api/core/data-contracts';
vi.mock('svelte', async () => {
  const actual = await vi.importActual<typeof import('svelte')>('svelte');
  // @ts-expect-error svelte/internal ships no type declarations
  const client = (await import('svelte/internal')) as unknown as typeof import('svelte');
  return { ...actual, onMount: client.onMount, onDestroy: client.onDestroy };
});
vi.mock('@auth/sveltekit/client', () => ({ signIn: vi.fn(), signOut: vi.fn() }));
vi.mock('svelte-sonner', () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn() } }));
vi.mock('$lib/components/complex/lottie.svelte', () => import('$lib/components/ui/card/card-content.svelte'));
vi.mock('$app/stores', async () => {
  const { readable } = await import('svelte/store');
  const token = `x.${btoa(JSON.stringify({ exp: 4102444800 }))}.x`;
  return {
    page: readable({ data: { session: { access_token: token, roles: ['admin'] } } }),
    navigating: readable(null),
    updated: readable(false),
  };
});
const { toast } = await import('svelte-sonner');
const { default: SwitchesPage } = await import('./+page.svelte');

// Made-up people and reasons.
const OPEN_STATE: ServiceSwitchStateRes = { enabled: true, changedAt: null, changedBy: null, reason: null };
const answer = (over: Partial<ServiceSwitchesAdminRes> = {}): ServiceSwitchesAdminRes => ({
  deposits: OPEN_STATE,
  newBookings: OPEN_STATE,
  history: [],
  ...over,
});

let current: ServiceSwitchesAdminRes;
let puts: { path: string; body: { enabled: boolean; reason: string } }[] = [];
let putStatus = 200;
let component: InstanceType<typeof SwitchesPage> | undefined;

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

async function fakeZinc(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const url = new URL(String(input));
  if (init?.method === 'PUT') {
    puts.push({ path: url.pathname, body: JSON.parse(String(init.body)) });
    if (putStatus !== 200) {
      return json(
        { type: 'https://api.zinc.test/docs/zinc/api/v1/unchanged', title: 'Conflict', status: putStatus, detail: 'x' },
        putStatus,
      );
    }
    const key = url.pathname.endsWith('/deposits') ? 'deposits' : 'newBookings';
    current = {
      ...current,
      [key]: {
        enabled: puts.at(-1)!.body.enabled,
        changedAt: '2026-01-02T03:04:05Z',
        changedBy: 'person.one',
        reason: puts.at(-1)!.body.reason,
      },
      history: [
        {
          key: url.pathname.endsWith('/deposits') ? 'deposits' : 'new_bookings',
          enabled: puts.at(-1)!.body.enabled,
          action: puts.at(-1)!.body.enabled ? 'resumed' : 'paused',
          changedAt: '2026-01-02T03:04:05Z',
          changedBy: 'person.one',
          reason: puts.at(-1)!.body.reason,
        },
        ...current.history,
      ],
    };
    return json(current);
  }
  if (url.pathname.endsWith('/Service/switches/history')) return json(current);
  return json({}, 404);
}

const q = (sel: string) => document.querySelector<HTMLElement>(sel);
const flip = (key: string) => q(`[data-testid="switch-flip-${key}"]`) as HTMLButtonElement;
const confirm = () => q('[data-testid="switch-confirm"]') as HTMLButtonElement;
const reasonBox = () => q('#switch-reason') as HTMLTextAreaElement;

async function typeReason(value: string) {
  reasonBox().value = value;
  reasonBox().dispatchEvent(new Event('input', { bubbles: true }));
  await tick();
}
async function mountPage() {
  component = new SwitchesPage({ target: document.body });
  await vi.waitFor(() => expect(flip('deposits')).not.toBeNull());
}
async function openDialog(key: string) {
  flip(key).click();
  await vi.waitFor(() => expect(confirm()).not.toBeNull());
}

beforeAll(async () => {
  await waitLocale('en');
});
beforeEach(() => {
  current = answer();
  puts = [];
  putStatus = 200;
  vi.mocked(toast.success).mockClear();
  vi.mocked(toast.error).mockClear();
  vi.stubGlobal('fetch', vi.fn(fakeZinc));
  Element.prototype.scrollIntoView ??= () => {};
});
afterEach(async () => {
  component?.$destroy();
  component = undefined;
  await new Promise(resolve => setTimeout(resolve, 50));
  document.body.innerHTML = '';
  vi.unstubAllGlobals();
});

describe('/service-switches', () => {
  it('shows two cards, both Open when nothing was ever changed, with a Pause button each', async () => {
    await mountPage();
    expect(q('[data-testid="switches-title"]')!.textContent).toBe('Service switches');
    expect(q('[data-testid="switch-state-deposits"]')!.textContent!.trim()).toBe('Open');
    expect(q('[data-testid="switch-state-new_bookings"]')!.textContent!.trim()).toBe('Open');
    expect(flip('deposits').textContent!.trim()).toBe('Pause');
    expect(flip('new_bookings').textContent!.trim()).toBe('Pause');
    expect(document.body.textContent).toContain('Never changed from here.');
  });

  it('a paused switch shows who, when and why, and offers Resume; the history lists the newest changes', async () => {
    current = answer({
      deposits: {
        enabled: false,
        changedAt: '2026-01-02T03:04:05Z',
        changedBy: 'person.one',
        reason: 'checking the books',
      },
      history: [
        {
          key: 'deposits',
          enabled: false,
          action: 'paused',
          changedAt: '2026-01-02T03:04:05Z',
          changedBy: 'person.one',
          reason: 'checking the books',
        },
      ],
    });
    await mountPage();
    const card = q('[data-testid="switch-deposits"]')!.textContent!;
    expect(q('[data-testid="switch-state-deposits"]')!.textContent!.trim()).toBe('Paused');
    expect(card).toContain('Changed by person.one');
    expect(card).toContain('Why: checking the books');
    expect(flip('deposits').textContent!.trim()).toBe('Resume');
    expect(document.querySelectorAll('[data-testid="switch-history-row"]')).toHaveLength(1);
    expect(q('[data-testid="switch-history"]')!.textContent).toContain('Deposits: Paused by person.one');
  });

  it('the dialog needs a reason: confirm stays off for empty and too-short text and no request is sent', async () => {
    await mountPage();
    await openDialog('deposits');
    expect(confirm().disabled).toBe(true);
    await typeReason('ab');
    expect(confirm().disabled).toBe(true);
    await typeReason('   ');
    expect(confirm().disabled).toBe(true);
    await typeReason('a'.repeat(501));
    expect(confirm().disabled).toBe(true);
    confirm().click();
    await tick();
    expect(puts).toHaveLength(0);
    await typeReason('abc');
    expect(confirm().disabled).toBe(false);
  });

  it('pausing sends PUT Service/switches/deposits with enabled=false and the reason, then shows Paused and a toast', async () => {
    await mountPage();
    await openDialog('deposits');
    await typeReason('  planned maintenance  ');
    confirm().click();
    await vi.waitFor(() => expect(puts).toHaveLength(1));
    expect(puts[0].path).toBe('/api/v1.0/Service/switches/deposits');
    expect(puts[0].body).toEqual({ enabled: false, reason: 'planned maintenance' });
    await vi.waitFor(() => expect(q('[data-testid="switch-state-deposits"]')!.textContent!.trim()).toBe('Paused'));
    expect(q('[data-testid="switch-state-new_bookings"]')!.textContent!.trim()).toBe('Open');
    expect(toast.success).toHaveBeenCalledWith('Deposits paused.');
    expect(flip('deposits').textContent!.trim()).toBe('Resume');
  });

  it('resuming new bookings sends enabled=true on the new_bookings key', async () => {
    current = answer({
      newBookings: { enabled: false, changedAt: '2026-01-02T03:04:05Z', changedBy: 'person.one', reason: 'old reason' },
    });
    await mountPage();
    await openDialog('new_bookings');
    await typeReason('all clear');
    confirm().click();
    await vi.waitFor(() => expect(puts).toHaveLength(1));
    expect(puts[0].path).toBe('/api/v1.0/Service/switches/new_bookings');
    expect(puts[0].body).toEqual({ enabled: true, reason: 'all clear' });
    await vi.waitFor(() => expect(toast.success).toHaveBeenCalledWith('New bookings resumed.'));
  });

  it('a refused flip toasts the error and leaves the card as it was', async () => {
    putStatus = 400;
    await mountPage();
    await openDialog('deposits');
    await typeReason('some reason');
    confirm().click();
    await vi.waitFor(() => expect(toast.error).toHaveBeenCalled());
    expect(toast.success).not.toHaveBeenCalled();
    expect(q('[data-testid="switch-state-deposits"]')!.textContent!.trim()).toBe('Open');
  });
});
