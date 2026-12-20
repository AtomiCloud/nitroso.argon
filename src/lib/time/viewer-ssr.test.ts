import { describe, expect, it, vi } from 'vitest';

// Like SvelteKit, resolve the page store from the current component/request context.
vi.mock('$app/stores', async () => {
  const { getContext } = await import('svelte');
  return {
    page: {
      subscribe: (run: (value: unknown) => void) =>
        getContext<{ subscribe: (run: (value: unknown) => void) => () => void }>('request-page').subscribe(run),
    },
  };
});

import { readable } from 'svelte/store';
import ViewerTime from './fixtures/ViewerTime.svelte';

const owner = '2026-12-20T05:53:26Z';
function render(zone: string | null) {
  return (ViewerTime as unknown as { render: (props: object, options: object) => { html: string } }).render(
    { value: owner },
    { context: new Map([['request-page', readable({ data: { viewerTimeZone: zone } })]]) },
  ).html;
}

describe('request-scoped viewer time rendering', () => {
  it('two server renders cannot leak a viewer zone; train text stays identical', () => {
    const first = render('America/Los_Angeles');
    const second = render('Asia/Singapore');
    expect(first).toContain('19 Dec 2026, 9:53 pm PST');
    expect(second).toContain('20 Dec 2026, 1:53 pm');
    expect(second).not.toContain('PST');
    expect(render('America/Los_Angeles')).toBe(first);
    expect(first.match(/<span data-train[^>]*>(.*?)<\/span>/)?.[1]).toBe('1:00 pm');
    expect(second.match(/<span data-train[^>]*>(.*?)<\/span>/)?.[1]).toBe('1:00 pm');
    expect(first).toContain('datetime="2026-12-20T05:53:26.000Z"');
    expect(first).toContain('visibility: visible');
  });
  it('reserves space for a first visit without painting a wrong time', () => {
    expect(render(null)).toContain('visibility: hidden');
    expect(render('bad/zone')).toContain('visibility: hidden');
  });
});
