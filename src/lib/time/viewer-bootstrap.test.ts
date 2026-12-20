import html from '../../app.html?raw';
import { describe, expect, it } from 'vitest';

const script = html.match(/<script id="viewer-time-zone"[^>]*>([\s\S]*?)<\/script>/)![1];
// Test-only execution of the actual template against isolated browser interfaces.
const execute = new Function('document', 'Intl', 'location', script);

function bootstrap(zone: string, cookie = '', protocol = 'https:') {
  const classes = new Set<string>();
  const writes: string[] = [];
  const document = {
    documentElement: { classList: { add: (name: string) => classes.add(name) } },
    get cookie() {
      return cookie;
    },
    set cookie(value: string) {
      writes.push(value);
      cookie = value.split(';')[0];
    },
  };
  execute(document, { DateTimeFormat: () => ({ resolvedOptions: () => ({ timeZone: zone }) }) }, { protocol });
  return { classes, writes, cookie };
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
  it('puts the static bootstrap and mask before body text and preserves Cloudflare fallback generation', () => {
    expect(html.indexOf('<script id="viewer-time-zone">')).toBeLessThan(html.indexOf('<body'));
    expect(html.indexOf('<style id="viewer-time-zone-mask">')).toBeLessThan(html.indexOf('<body'));
    // SvelteKit rejects nonce placeholders when Cloudflare generates its static 404 fallback.
    expect(html).not.toContain('%sveltekit.nonce%');
    expect(html).toMatch(/\.viewer-tz-pending \[data-event-time\][\s\S]*?visibility: hidden !important/);
  });
});
