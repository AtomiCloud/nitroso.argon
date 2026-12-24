import type { BeforeNavigate } from '@sveltejs/kit';

const RELOADED_AT = 'chunk-reload-at';

/**
 * Keeps a tab that was opened before a release working after it. The files such a tab still wants are gone, so its next
 * move has to be a full page load, and that load must end where the visitor was going.
 */
export function staleBuildGuard() {
  // where the move in progress is heading; null when the tab is at rest
  let destination: string | null = null;

  return {
    /** Returns true when the move was turned into a full page load. */
    leave({ to, type, willUnload, cancel }: BeforeNavigate, updated: boolean): boolean {
      if (willUnload || !to?.url) return false;
      destination = to.url.href;
      if (!updated) return false;
      // Only one of the two may run: left alone, the client-side move goes on beside the page load, fails on a missing
      // file and can take the tab somewhere else. (Back/Forward already changed the address; cancelling would undo it.)
      if (type !== 'popstate') cancel();
      location.href = destination;
      return true;
    },

    arrived() {
      destination = null;
    },

    /**
     * Last resort when a file is missing although no new release was noticed yet (it landed between version polls):
     * load once from the server. A tab on its way somewhere is sent there, because reloading the page it is leaving
     * would drop, for example, the confirmation of a purchase. The timestamp prevents a loop if the cause is another.
     */
    onRejection(e: Pick<PromiseRejectionEvent, 'reason'>) {
      const msg = String((e.reason as Error | undefined)?.message ?? e.reason ?? '');
      if (!msg.includes('dynamically imported module')) return;
      const last = Number(sessionStorage.getItem(RELOADED_AT) ?? '0');
      if (Date.now() - last < 60_000) return;
      sessionStorage.setItem(RELOADED_AT, String(Date.now()));
      if (destination != null) location.href = destination;
      else location.reload();
    },
  };
}
