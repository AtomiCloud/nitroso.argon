import { afterEach, describe, expect, it, vi } from 'vitest';
import { get } from 'svelte/store';

vi.mock('$app/environment', () => ({ browser: true }));
vi.mock('$app/stores', async () => {
  const { readable } = await import('svelte/store');
  return { page: readable({ data: { viewerTimeZone: 'Asia/Singapore' } }) };
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('viewer zone after mount', () => {
  it('keeps the pre-paint mask until subscribers have the device zone', async () => {
    const NativeFormatter = Intl.DateTimeFormat;
    vi.spyOn(Intl, 'DateTimeFormat').mockImplementation(function (
      locales?: string | string[],
      options?: Intl.DateTimeFormatOptions,
    ) {
      return locales == null && options == null
        ? new NativeFormatter('en-US', { timeZone: 'America/Los_Angeles' })
        : new NativeFormatter(locales, options);
    });
    const { viewerTz, detectViewerTimeZone } = await import('./viewer-store');
    const classes = new Set(['viewer-tz-pending']);
    let cookie = 'tz=Asia%2FSingapore';
    const writes: string[] = [];
    const observedAtRemoval: (string | null)[] = [];
    vi.stubGlobal('location', { protocol: 'https:' });
    vi.stubGlobal('document', {
      get cookie() {
        return cookie;
      },
      set cookie(value: string) {
        writes.push(value);
        cookie = value.split(';')[0];
      },
      documentElement: {
        classList: {
          remove(name: string) {
            observedAtRemoval.push(get(viewerTz));
            classes.delete(name);
          },
        },
      },
    });
    expect(get(viewerTz)).toBe('Asia/Singapore');
    const mounted = detectViewerTimeZone();
    expect(classes.has('viewer-tz-pending')).toBe(true);
    await mounted;
    expect(get(viewerTz)).toBe('America/Los_Angeles');
    expect(observedAtRemoval).toEqual(['America/Los_Angeles']);
    expect(classes.has('viewer-tz-pending')).toBe(false);
    expect(writes[0]).toContain(';secure');
  });
});
