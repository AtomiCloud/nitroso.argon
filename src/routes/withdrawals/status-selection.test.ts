// @vitest-environment jsdom
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { tick } from 'svelte';
import { waitLocale } from 'svelte-i18n';
import type { Writable } from 'svelte/store';
const nav = vi.hoisted(() => ({ callbacks: [] as Array<() => void>, goto: vi.fn() }));
vi.mock('svelte', async () => {
  const actual = await vi.importActual<typeof import('svelte')>('svelte');
  // @ts-expect-error svelte/internal ships no type declarations
  const client = (await import('svelte/internal')) as unknown as typeof import('svelte');
  return { ...actual, onMount: client.onMount, onDestroy: client.onDestroy };
});
vi.mock('$app/navigation', () => ({
  goto: nav.goto,
  afterNavigate: (callback: () => void) => nav.callbacks.push(callback),
}));
vi.mock('$app/stores', async () => {
  const { writable, readable } = await import('svelte/store');
  return {
    page: writable({ data: { locale: 'en' }, url: new URL('https://example.test/withdrawals?inProgress=true') }),
    navigating: readable(null),
    updated: readable(false),
  };
});
vi.mock('../../store', async () => {
  const { readable, writable } = await import('svelte/store');
  return { api: readable({}), problem: writable(null) };
});
vi.mock('lottie-web', () => ({ loadAnimation: vi.fn(() => ({ setSpeed: vi.fn() })) }));
vi.mock('svelte-sonner', () => ({ toast: { info: vi.fn(), error: vi.fn() } }));
const { page } = await import('$app/stores');
const { default: Withdrawals } = await import('./+page.svelte');
let component: { $destroy(): void } | null = null;
beforeAll(async () => {
  await waitLocale('en');
});
afterEach(() => {
  component?.$destroy();
  component = null;
  document.body.innerHTML = '';
  nav.callbacks.length = 0;
});
const navigate = async (query: string) => {
  (page as unknown as Writable<{ data: { locale: string }; url: URL }>).set({
    data: { locale: 'en' },
    url: new URL(`https://example.test/withdrawals?${query}`),
  });
  await tick();
  nav.callbacks.forEach(callback => callback());
  await tick();
  await tick();
};
describe('withdrawal status Select on history navigation', () => {
  it('clears the real Bits UI selection after Completed → Back to the open-only URL', async () => {
    component = new Withdrawals({ target: document.body, props: { data: { result: ['ok', []] } as never } });
    await tick();
    await navigate('status=Completed');
    expect(document.querySelector('[data-testid="withdrawal-status-filter"]')?.textContent).toContain('Completed');
    await navigate('inProgress=true');
    const label = document.querySelector('[data-testid="withdrawal-status-filter"]')?.textContent;
    expect(label).not.toContain('Completed');
    expect(label).toContain('None');
  });
});
