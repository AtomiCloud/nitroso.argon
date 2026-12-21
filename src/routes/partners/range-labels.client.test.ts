// @vitest-environment jsdom
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { tick } from 'svelte';
import { waitLocale } from 'svelte-i18n';
import type { Writable } from 'svelte/store';

vi.mock('svelte', async () => {
  const actual = await vi.importActual<typeof import('svelte')>('svelte');
  // @ts-expect-error svelte/internal ships no type declarations
  const client = (await import('svelte/internal')) as unknown as typeof import('svelte');
  return { ...actual, onMount: client.onMount, onDestroy: client.onDestroy };
});
vi.mock('$app/stores', async () => {
  const { writable, readable } = await import('svelte/store');
  return {
    page: writable({ data: { locale: 'en' }, url: new URL('https://example.test/partners?from=12-2026&to=12-2026') }),
    navigating: readable(null),
    updated: readable(false),
  };
});
vi.mock('$app/navigation', () => ({ goto: vi.fn(), afterNavigate: vi.fn(), invalidateAll: vi.fn() }));
vi.mock('../../store', async () => {
  const { readable } = await import('svelte/store');
  return { api: readable({}) };
});
vi.mock('lottie-web', () => ({ loadAnimation: vi.fn(() => ({ setSpeed: vi.fn() })) }));

const { page } = await import('$app/stores');
const { default: Partners } = await import('./+page.svelte');
let component: { $destroy(): void } | null = null;
beforeAll(async () => {
  await Promise.all(['en', 'zh', 'ms'].map(locale => waitLocale(locale)));
});
afterEach(() => {
  component?.$destroy();
  component = null;
  document.body.innerHTML = '';
});

describe('selected partner date boundaries', () => {
  it.each([
    ['en', 'From', 'To'],
    ['zh', '从', '至'],
    ['ms', 'Dari', 'Hingga'],
  ])('keeps both boundary labels with selected dates in %s', async (locale, fromLabel, toLabel) => {
    (page as unknown as Writable<{ data: { locale: string }; url: URL }>).set({
      data: { locale },
      url: new URL('https://example.test/partners?from=12-2026&to=12-2026'),
    });
    component = new Partners({ target: document.body, props: { data: { result: ['ok', [[], []]] } as never } });
    await vi.waitFor(() => expect(document.querySelector('[data-testid="partner-range-from"]')).not.toBeNull());
    await tick();
    const from = document.querySelector('[data-testid="partner-range-from"]')!;
    const to = document.querySelector('[data-testid="partner-range-to"]')!;
    expect(from.textContent?.trim()).toMatch(new RegExp(`^${fromLabel}\\s+.*1`));
    expect(to.textContent?.trim()).toMatch(new RegExp(`^${toLabel}\\s+.*31`));
    expect(from.getAttribute('aria-label')).toBeNull();
    expect(to.getAttribute('aria-label')).toBeNull();
  });
});
