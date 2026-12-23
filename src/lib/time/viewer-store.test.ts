import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { get } from 'svelte/store';

// the zone the server read from the `tz` cookie; null = no (usable) cookie
const pageState = vi.hoisted(() => ({ zone: 'Asia/Singapore' as string | null }));
vi.mock('$app/environment', () => ({ browser: true }));
vi.mock('$app/stores', async () => {
  const { readable } = await import('svelte/store');
  // read the zone when subscribed (the mock factory runs once, each test sets pageState.zone)
  return {
    page: readable<{ data: { viewerTimeZone: string | null } }>(undefined, set => {
      set({ data: { viewerTimeZone: pageState.zone } });
    }),
  };
});
beforeEach(() => {
  pageState.zone = 'Asia/Singapore';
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
  it('falls back to Singapore time when detection fails and there is no cookie (pages waiting for a zone never spin)', async () => {
    pageState.zone = null;
    const s = await setup('intl');
    // before detection finishes the zone is unknown: pages wait (no premature Singapore render)
    expect(get(s.viewerTz)).toBeNull();
    await s.detectViewerTimeZone();
    expect(get(s.viewerTz)).toBe('Asia/Singapore');
    expect(s.classes.has('viewer-tz-pending')).toBe(false);
    expect(s.classes.has('viewer-tz-fallback')).toBe(true);
  });
  it('a valid cookie zone still wins over the Singapore fallback when detection fails', async () => {
    pageState.zone = 'Europe/London';
    const s = await setup('intl');
    await s.detectViewerTimeZone();
    expect(get(s.viewerTz)).toBe('Europe/London');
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
  // audit calendar days must not re-run the failing default-zone detection (the Singapore fallback has to reach the audit query too)
  it('converts explicit audit filters after detection throws (no cookie: Singapore day bounds)', async () => {
    pageState.zone = null;
    const s = await setup('intl');
    await s.detectViewerTimeZone();
    expect(get(s.viewerTz)).toBe('Asia/Singapore');
    const { buildQuery, EMPTY_FILTERS } = await import('../../routes/audit/audit');
    expect(buildQuery({ ...EMPTY_FILTERS, from: '2026-12-19', to: '2026-12-19' }, get(s.viewerTz))).toEqual({
      limit: 50,
      from: '2026-12-18T16:00:00.000Z',
      to: '2026-12-19T16:00:00.000Z',
    });
  });
  it('converts explicit audit filters after detection throws (valid cookie zone: its own day bounds)', async () => {
    pageState.zone = 'America/Los_Angeles';
    const s = await setup('intl');
    await s.detectViewerTimeZone();
    expect(get(s.viewerTz)).toBe('America/Los_Angeles');
    const { buildQuery, EMPTY_FILTERS } = await import('../../routes/audit/audit');
    expect(buildQuery({ ...EMPTY_FILTERS, from: '2026-12-19', to: '2026-12-19' }, get(s.viewerTz))).toEqual({
      limit: 50,
      from: '2026-12-19T08:00:00.000Z',
      to: '2026-12-20T08:00:00.000Z',
    });
  });
  it('a DST gap and an overlap day, in an explicit zone, with detection throwing', async () => {
    pageState.zone = null;
    await setup('intl');
    const { viewerDayStartIso, viewerDayEndExclusiveIso } = await import('../../routes/audit/audit');
    // 23-hour day (clocks forward) and 25-hour day (clocks back) in Los Angeles
    expect(viewerDayStartIso('2026-03-08', 'America/Los_Angeles')).toBe('2026-03-08T08:00:00.000Z');
    expect(viewerDayEndExclusiveIso('2026-03-08', 'America/Los_Angeles')).toBe('2026-03-09T07:00:00.000Z');
    expect(viewerDayStartIso('2026-11-01', 'America/Los_Angeles')).toBe('2026-11-01T07:00:00.000Z');
    expect(viewerDayEndExclusiveIso('2026-11-01', 'America/Los_Angeles')).toBe('2026-11-02T08:00:00.000Z');
    // Havana: midnight itself is skipped on 2026-03-08 (the LATER instant) and repeated on 2026-11-01 (the EARLIER one)
    expect(viewerDayStartIso('2026-03-08', 'America/Havana')).toBe('2026-03-08T05:00:00.000Z');
    expect(viewerDayStartIso('2026-11-01', 'America/Havana')).toBe('2026-11-01T04:00:00.000Z');
  });
});
