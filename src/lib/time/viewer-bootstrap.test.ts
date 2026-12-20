import html from '../../app.html?raw';
import { describe, expect, it } from 'vitest';

const script = html.match(/<script id="viewer-time-zone"[^>]*>([\s\S]*?)<\/script>/)![1];
// Test-only execution of the actual template against isolated browser interfaces.
const execute = new Function('document', 'Intl', 'location', 'window', script);

function bootstrap(zone: string, cookie = '', protocol = 'https:', failure?: 'intl' | 'read' | 'write') {
  const classes = new Set<string>();
  const writes: string[] = [];
  const timers: { callback: () => void; delay: number }[] = [];
  const document = {
    documentElement: {
      classList: {
        add: (name: string) => classes.add(name),
        remove: (name: string) => classes.delete(name),
      },
    },
    get cookie() {
      if (failure === 'read') throw new Error('cookies blocked');
      return cookie;
    },
    set cookie(value: string) {
      if (failure === 'write') throw new Error('cookies blocked');
      writes.push(value);
      cookie = value.split(';')[0];
    },
  };
  const window = {
    __viewerTzFailsafe: undefined as number | undefined,
    setTimeout(callback: () => void, delay: number) {
      timers.push({ callback, delay });
      return 7;
    },
  };
  execute(
    document,
    {
      DateTimeFormat: () => {
        if (failure === 'intl') throw new Error('browser detection failed');
        return { resolvedOptions: () => ({ timeZone: zone }) };
      },
    },
    { protocol },
    window,
  );
  return { classes, writes, cookie, timers, window };
}

describe('viewer-zone pre-paint bootstrap from the real app template', () => {
  it('does not mask or rewrite an already matching cookie', () => {
    const state = bootstrap('America/Los_Angeles', 'tz=America%2FLos_Angeles');
    expect(state.classes.size).toBe(0);
    expect(state.writes).toEqual([]);
  });
  it.each(['', 'tz=Asia%2FSingapore', 'tz=Invalid%2FZone', 'tz=%ZZ'])(
    'masks before paint and repairs missing/stale/invalid cookies: %s',
    cookie => {
      const state = bootstrap('America/Los_Angeles', cookie);
      expect(state.classes.has('viewer-tz-pending')).toBe(true);
      expect(state.cookie).toBe('tz=America%2FLos_Angeles');
      expect(state.writes).toEqual(['tz=America%2FLos_Angeles;path=/;max-age=31536000;samesite=lax;secure']);
    },
  );
  it('also handles a Pacific cookie on a Singapore device, without Secure on HTTP', () => {
    const state = bootstrap('Asia/Singapore', 'tz=America%2FLos_Angeles', 'http:');
    expect(state.classes.has('viewer-tz-pending')).toBe(true);
    expect(state.writes[0]).toBe('tz=Asia%2FSingapore;path=/;max-age=31536000;samesite=lax');
  });
  it('reveals server-rendered times after three seconds if mounting never completes', () => {
    const state = bootstrap('America/Los_Angeles');
    expect(state.window.__viewerTzFailsafe).toBe(7);
    expect(state.timers).toHaveLength(1);
    expect(state.timers[0].delay).toBe(3000);
    state.timers[0].callback();
    expect(state.classes.has('viewer-tz-pending')).toBe(false);
    expect(state.classes.has('viewer-tz-fallback')).toBe(true);
  });
  it('keeps the failsafe even when browser detection throws', () => {
    const state = bootstrap('America/Los_Angeles', '', 'https:', 'intl');
    state.timers[0].callback();
    expect(state.classes.has('viewer-tz-fallback')).toBe(true);
  });
  it.each(['read', 'write'] as const)('still masks stale times when cookie %s is blocked', failure => {
    const state = bootstrap('America/Los_Angeles', 'tz=Asia%2FSingapore', 'https:', failure);
    expect(state.classes.has('viewer-tz-pending')).toBe(true);
    state.timers[0].callback();
    expect(state.classes.has('viewer-tz-pending')).toBe(false);
    expect(state.classes.has('viewer-tz-fallback')).toBe(true);
  });
  it('reveals server text without JavaScript, including initially hidden no-cookie text', () => {
    expect(html).toMatch(/<noscript>[\s\S]*?\[data-event-time\][\s\S]*?visibility:\s*visible !important/);
  });
  it('puts the static bootstrap and mask before body text and preserves Cloudflare fallback generation', () => {
    expect(html.indexOf('<script id="viewer-time-zone">')).toBeLessThan(html.indexOf('<body'));
    expect(html.indexOf('<style id="viewer-time-zone-mask">')).toBeLessThan(html.indexOf('<body'));
    expect(html).not.toContain('%sveltekit.nonce%');
    expect(html).toMatch(/\.viewer-tz-pending \[data-event-time\][\s\S]*?visibility: hidden !important/);
    expect(html).toMatch(/\.viewer-tz-fallback \[data-event-time\][\s\S]*?visibility: visible !important/);
  });
});
