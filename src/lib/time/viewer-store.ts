import { browser } from '$app/environment';
import { page } from '$app/stores';
import { derived, writable } from 'svelte/store';
import { tick } from 'svelte';
import { SINGAPORE_ZONE, TIME_ZONE_COOKIE, validTimeZone } from './viewer-zone';
export { reserveEventTime } from './viewer-zone';

// Only written after mount, in the browser. SSR always reads request-scoped page data.
const clientZone = writable<string | null>(null);
// Set once detection has finished (with or without a zone): from then on a viewer with no usable zone (detection failed and
// no cookie) reads Singapore time, so pages that wait for a zone (e.g. /audit) never wait forever.
const detectionDone = writable(false);
export const viewerTz = derived(
  [page, clientZone, detectionDone],
  ([$page, $client, $done]) =>
    (browser ? $client : null) ??
    validTimeZone($page.data.viewerTimeZone) ??
    (browser && $done ? SINGAPORE_ZONE : null),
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
    detectionDone.set(true);
    if (applied) root.classList.remove('viewer-tz-fallback');
    else root.classList.add('viewer-tz-fallback');
  }
}
