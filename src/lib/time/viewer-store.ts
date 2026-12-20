import { browser } from '$app/environment';
import { page } from '$app/stores';
import { derived, writable } from 'svelte/store';
import { tick } from 'svelte';
import { TIME_ZONE_COOKIE, validTimeZone } from './viewer-zone';
export { reserveEventTime } from './viewer-zone';

// Only written after mount, in the browser. SSR always reads request-scoped page data.
const clientZone = writable<string | null>(null);
export const viewerTz = derived(
  [page, clientZone],
  ([$page, $client]) => (browser ? $client : null) ?? validTimeZone($page.data.viewerTimeZone),
);

export async function detectViewerTimeZone(): Promise<void> {
  if (!browser) return;
  const root = document.documentElement;
  let applied = false;
  try {
    const zone = validTimeZone(Intl.DateTimeFormat().resolvedOptions().timeZone);
    if (!zone) return;
    // Persistence is optional: blocked cookies must not prevent local display.
    try {
      const cookie = document.cookie
        .split(';')
        .map(v => v.trim())
        .find(v => v.startsWith(`${TIME_ZONE_COOKIE}=`));
      if (cookie !== `${TIME_ZONE_COOKIE}=${encodeURIComponent(zone)}`) {
        document.cookie = `${TIME_ZONE_COOKIE}=${encodeURIComponent(zone)};path=/;max-age=31536000;samesite=lax${location.protocol === 'https:' ? ';secure' : ''}`;
      }
    } catch {
      /* Display still follows the device when cookie access is unavailable. */
    }
    clientZone.set(zone);
    // Keep the pre-paint mask until every subscriber has the device's zone.
    await tick();
    applied = true;
  } catch {
    // A detection/hydration error must not leave all event text invisible.
  } finally {
    if (window.__viewerTzFailsafe != null) window.clearTimeout(window.__viewerTzFailsafe);
    delete window.__viewerTzFailsafe;
    root.classList.remove('viewer-tz-pending');
    if (applied) root.classList.remove('viewer-tz-fallback');
    else root.classList.add('viewer-tz-fallback');
  }
}
