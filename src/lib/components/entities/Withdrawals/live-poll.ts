/**
 * Live polling for withdrawals that are still moving money.
 *
 * Pure and framework-free: the timers, the clock and the tab visibility are injected, so vitest can
 * drive it with fake timers. A poller only READS: it never decides anything about approval safety
 * (the ApprovalSafety lock is untouched by polling).
 *
 * Rules:
 *  - polls every {@link FAST_POLL_MS} for the first {@link BACKOFF_AFTER_MS}, then every {@link SLOW_POLL_MS}
 *  - stops as soon as the freshly applied value is no longer in flight
 *  - pauses while the tab is hidden, and polls right away when it becomes visible again
 *  - never runs two polls at once, and a result that arrives after stop() is thrown away
 */

export const FAST_POLL_MS = 3_000;
export const SLOW_POLL_MS = 10_000;
export const BACKOFF_AFTER_MS = 60_000;

export interface PollEnv {
  setTimeout(fn: () => void, ms: number): unknown;
  clearTimeout(handle: unknown): void;
  now(): number;
  isVisible(): boolean;
  /** subscribe to tab visibility changes; returns the unsubscribe function */
  onVisibilityChange(cb: () => void): () => void;
}

/** The real browser environment. Resolved lazily so importing this module on the server is harmless. */
export function browserPollEnv(): PollEnv {
  return {
    setTimeout: (fn, ms) => setTimeout(fn, ms),
    clearTimeout: handle => clearTimeout(handle as ReturnType<typeof setTimeout>),
    now: () => Date.now(),
    isVisible: () => typeof document === 'undefined' || document.visibilityState !== 'hidden',
    onVisibilityChange: cb => {
      if (typeof document === 'undefined') return () => {};
      document.addEventListener('visibilitychange', cb);
      return () => document.removeEventListener('visibilitychange', cb);
    },
  };
}

export interface PollTiming {
  fastMs?: number;
  slowMs?: number;
  backoffAfterMs?: number;
}

/** How long to wait before the next poll, given how long this poller has been running. */
export function pollDelay(elapsedMs: number, timing: PollTiming = {}): number {
  const { fastMs = FAST_POLL_MS, slowMs = SLOW_POLL_MS, backoffAfterMs = BACKOFF_AFTER_MS } = timing;
  return elapsedMs >= backoffAfterMs ? slowMs : fastMs;
}

export interface LivePollerOptions<R, C> extends PollTiming {
  /** one read of the withdrawal; a rejection counts as a failed poll and polling carries on */
  fetch(): Promise<R>;
  /**
   * Apply a fetched result and return the value that is CURRENT afterwards (the applied one, or the
   * existing one when the result was discarded as stale/invalid). The poller keeps going while that is in flight.
   */
  apply(result: R): C;
  isInFlight(current: C): boolean;
  env?: PollEnv;
}

export interface LivePoller<C> {
  /** call with the current value whenever it changes: starts polling while it is in flight, stops once it is not */
  sync(current: C): void;
  stop(): void;
  readonly running: boolean;
}

export function createLivePoller<R, C>(opts: LivePollerOptions<R, C>): LivePoller<C> {
  const env = opts.env ?? browserPollEnv();
  let running = false;
  let busy = false;
  let timer: unknown = null;
  let startedAt = 0;
  let generation = 0;
  let unsubscribe: (() => void) | null = null;

  const clearTimer = () => {
    if (timer !== null) {
      env.clearTimeout(timer);
      timer = null;
    }
  };

  function schedule() {
    // one timer at a time, none while a poll is running, none while the tab is hidden
    if (!running || timer !== null || busy || !env.isVisible()) return;
    timer = env.setTimeout(() => void tick(), pollDelay(env.now() - startedAt, opts));
  }

  async function tick() {
    timer = null;
    if (!running || busy || !env.isVisible()) return;
    busy = true;
    const gen = generation;
    let result: R | undefined;
    let failed = false;
    try {
      result = await opts.fetch();
    } catch {
      failed = true;
    }
    busy = false;
    if (gen !== generation) {
      // stopped (and maybe restarted) while this poll was out: its answer is stale
      if (running) schedule();
      return;
    }
    if (!failed) {
      const current = opts.apply(result as R);
      if (!opts.isInFlight(current)) {
        stop();
        return;
      }
    }
    schedule();
  }

  function onVisibility() {
    if (!running) return;
    if (!env.isVisible()) {
      clearTimer();
      return;
    }
    // back on screen: catch up right away instead of waiting out the interval
    if (timer !== null) clearTimer();
    if (!busy) void tick();
  }

  function start() {
    if (running) return;
    running = true;
    generation++;
    startedAt = env.now();
    unsubscribe = env.onVisibilityChange(onVisibility);
    schedule();
  }

  function stop() {
    if (!running) return;
    running = false;
    generation++;
    clearTimer();
    unsubscribe?.();
    unsubscribe = null;
  }

  return {
    sync(current) {
      if (opts.isInFlight(current)) start();
      else stop();
    },
    stop,
    get running() {
      return running;
    },
  };
}

export interface LivePollGroupOptions<R, C> extends PollTiming {
  fetch(id: string): Promise<R>;
  apply(id: string, result: R): C;
  isInFlight(current: C): boolean;
  env?: PollEnv;
}

export interface LivePollGroup<C> {
  /** the rows currently on screen, by id: starts a poller for each in-flight one and stops the rest */
  sync(rows: ReadonlyArray<{ id: string; value: C }>): void;
  stop(): void;
  /** ids with a running poller */
  readonly ids: string[];
}

/** One independent poller per id: the same id is never polled twice at once. */
export function createLivePollGroup<R, C>(opts: LivePollGroupOptions<R, C>): LivePollGroup<C> {
  const pollers = new Map<string, LivePoller<C>>();
  return {
    sync(rows) {
      const seen = new Set<string>();
      for (const row of rows) {
        if (seen.has(row.id)) continue;
        seen.add(row.id);
        let poller = pollers.get(row.id);
        if (!poller) {
          const id = row.id;
          poller = createLivePoller<R, C>({
            fetch: () => opts.fetch(id),
            apply: result => opts.apply(id, result),
            isInFlight: opts.isInFlight,
            env: opts.env,
            fastMs: opts.fastMs,
            slowMs: opts.slowMs,
            backoffAfterMs: opts.backoffAfterMs,
          });
          pollers.set(id, poller);
        }
        poller.sync(row.value);
      }
      for (const [id, poller] of pollers) {
        if (!seen.has(id)) {
          poller.stop();
          pollers.delete(id);
        }
      }
    },
    stop() {
      for (const poller of pollers.values()) poller.stop();
      pollers.clear();
    },
    get ids() {
      return [...pollers.entries()].filter(([, p]) => p.running).map(([id]) => id);
    },
  };
}
