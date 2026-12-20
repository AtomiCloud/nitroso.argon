import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { get } from 'svelte/store';

vi.mock('$app/environment', () => ({ browser: true }));
vi.mock('$app/stores', async () => {
  const { readable } = await import('svelte/store');
  return { page: readable({ data: { viewerTimeZone: 'Asia/Singapore' } }) };
});
beforeEach(() => {
  vi.resetModules();
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

async function setup(failure?: 'intl' | 'read' | 'write') {
  const NativeFormatter = Intl.DateTimeFormat;
  vi.spyOn(Intl, 'DateTimeFormat').mockImplementation(function (
    locales?: string | string[],
    options?: Intl.DateTimeFormatOptions,
  ) {
    if (locales == null && options == null) {
      if (failure === 'intl') throw new Error('detection failed');
      return new NativeFormatter('en-US', { timeZone: 'America/Los_Angeles' });
    }
    return new NativeFormatter(locales, options);
  });
  const { viewerTz, detectViewerTimeZone } = await import('./viewer-store');
  const classes = new Set(['viewer-tz-pending']);
  let cookie = 'tz=Asia%2FSingapore';
  const writes: string[] = [];
  const atUnmask: (string | null)[] = [];
  const clearTimeout = vi.fn();
  const window = { __viewerTzFailsafe: 7 as number | undefined, clearTimeout };
  vi.stubGlobal('window', window);
  vi.stubGlobal('location', { protocol: 'https:' });
  vi.stubGlobal('document', {
    get cookie() {
      if (failure === 'read') throw new Error('cookies blocked');
      return cookie;
    },
    set cookie(value: string) {
      if (failure === 'write') throw new Error('cookies blocked');
      writes.push(value);
      cookie = value.split(';')[0];
    },
    documentElement: {
      classList: {
        add(name: string) {
          classes.add(name);
        },
        remove(name: string) {
          if (name === 'viewer-tz-pending') atUnmask.push(get(viewerTz));
          classes.delete(name);
        },
      },
    },
  });
  return { viewerTz, detectViewerTimeZone, classes, writes, atUnmask, clearTimeout, window };
}

describe('viewer zone after mount', () => {
  it('keeps the mask until subscribers update, then clears the failsafe timer', async () => {
    const s = await setup();
    expect(get(s.viewerTz)).toBe('Asia/Singapore');
    const mounted = s.detectViewerTimeZone();
    expect(s.classes.has('viewer-tz-pending')).toBe(true);
    await mounted;
    expect(get(s.viewerTz)).toBe('America/Los_Angeles');
    expect(s.atUnmask).toEqual(['America/Los_Angeles']);
    expect(s.classes.has('viewer-tz-pending')).toBe(false);
    expect(s.classes.has('viewer-tz-fallback')).toBe(false);
    expect(s.clearTimeout).toHaveBeenCalledWith(7);
    expect(s.window.__viewerTzFailsafe).toBeUndefined();
    expect(s.writes[0]).toContain(';secure');
  });
  it.each(['read', 'write'] as const)('still applies the viewer zone when cookie %s fails', async failure => {
    const s = await setup(failure);
    await s.detectViewerTimeZone();
    expect(get(s.viewerTz)).toBe('America/Los_Angeles');
    expect(s.classes.has('viewer-tz-pending')).toBe(false);
    expect(s.classes.has('viewer-tz-fallback')).toBe(false);
    expect(s.clearTimeout).toHaveBeenCalledWith(7);
  });
  it('reveals server text and clears the timer if detection fails during mount', async () => {
    const s = await setup('intl');
    await s.detectViewerTimeZone();
    expect(get(s.viewerTz)).toBe('Asia/Singapore');
    expect(s.classes.has('viewer-tz-pending')).toBe(false);
    expect(s.classes.has('viewer-tz-fallback')).toBe(true);
    expect(s.clearTimeout).toHaveBeenCalledWith(7);
    expect(s.window.__viewerTzFailsafe).toBeUndefined();
  });
});
