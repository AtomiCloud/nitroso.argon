/**
 * Live polling for withdrawals that are still moving money.
 *
 * Pure and framework-free: the timers, the clock and the tab visibility are injected, so vitest can
 * drive it with fake timers. A poller only READS: it never decides anything about approval safety.
 *
 * Rules:
 *  - polls every {@link FAST_POLL_MS} for the first {@link BACKOFF_AFTER_MS}, then every {@link SLOW_POLL_MS}
 *  - stops as soon as the freshly applied value is no longer in flight
 *  - pauses while the tab is hidden; polls again when it becomes visible (unless it polled < 2 s ago)
 *  - never runs two polls at once, and a result that arrives after stop() is thrown away
 *  - a failed poll backs off exponentially (x2 each time, capped at {@link MAX_BACKOFF_MS}); a 4xx answer
 *    (except 408 / 429) stops it at once, and {@link MAX_FAILURES} failures in a row make it give up.
 *    A poller that gave up reports `gaveUp`, so the page can offer a small "Refresh now" link.
 */

export const FAST_POLL_MS = 3_000;
export const SLOW_POLL_MS = 10_000;
export const BACKOFF_AFTER_MS = 60_000;
export const MAX_BACKOFF_MS = 60_000;
export const MAX_FAILURES = 10;
/** coming back to the tab does not poll again at once if a poll started less than this long ago */
export const MIN_RESUME_GAP_MS = 2_000;
export const DEFAULT_CONCURRENCY = 4;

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
  maxBackoffMs?: number;
  maxFailures?: number;
  minResumeGapMs?: number;
}

/** How long to wait before the next poll, given how long this poller has been running. */
export function pollDelay(elapsedMs: number, timing: PollTiming = {}): number {
  const { fastMs = FAST_POLL_MS, slowMs = SLOW_POLL_MS, backoffAfterMs = BACKOFF_AFTER_MS } = timing;
  return elapsedMs >= backoffAfterMs ? slowMs : fastMs;
}

/** The wait after `failures` failed polls in a row: the normal delay doubled each time, capped. */
export function backoffDelay(baseMs: number, failures: number, maxMs: number = MAX_BACKOFF_MS): number {
  if (failures <= 0) return baseMs;
  return Math.min(maxMs, baseMs * 2 ** failures);
}

/** The HTTP status carried by a thrown error / response, if any. */
export function statusOf(e: unknown): number | undefined {
  if (typeof e !== 'object' || e === null) return undefined;
  const o = e as { status?: unknown; response?: { status?: unknown } };
  if (typeof o.status === 'number') return o.status;
  if (typeof o.response?.status === 'number') return o.response.status;
  return undefined;
}

/** A 4xx (except 408 / 429) will not get better by asking again: stop. Everything else is worth another try. */
export function failureKind(e: unknown): 'fatal' | 'retry' {
  const status = statusOf(e);
  if (status !== undefined && status >= 400 && status < 500 && status !== 408 && status !== 429) return 'fatal';
  return 'retry';
}

export interface LivePollerOptions<R, C> extends PollTiming {
  /** one read of the withdrawal; a rejection counts as a failed poll */
  fetch(): Promise<R>;
  /**
   * Apply a fetched result and return the value that is CURRENT afterwards (the applied one, or the
   * existing one when the result was discarded as stale/invalid). The poller keeps going while that is in flight.
   */
  apply(result: R): C;
  isInFlight(current: C): boolean;
  env?: PollEnv;
  /** called whenever `running` / `gaveUp` changes */
  onChange?: () => void;
}

export interface LivePoller<C> {
  /** call with the current value whenever it changes: starts polling while it is in flight, stops once it is not */
  sync(current: C): void;
  stop(): void;
  /** one read right now (the manual "Refresh now"): true when it worked; a good read clears `gaveUp` and resumes */
  refresh(): Promise<boolean>;
  readonly running: boolean;
  /** polling stopped because reads kept failing (or were refused): the page should offer "Refresh now" */
  readonly gaveUp: boolean;
}

export function createLivePoller<R, C>(opts: LivePollerOptions<R, C>): LivePoller<C> {
  const env = opts.env ?? browserPollEnv();
  const maxFailures = opts.maxFailures ?? MAX_FAILURES;
  const maxBackoff = opts.maxBackoffMs ?? MAX_BACKOFF_MS;
  const resumeGap = opts.minResumeGapMs ?? MIN_RESUME_GAP_MS;
  let running = false;
  let gaveUp = false;
  let busy = false;
  let timer: unknown = null;
  let startedAt = 0;
  let lastPollAt = Number.NEGATIVE_INFINITY;
  let failures = 0;
  let generation = 0;
  let unsubscribe: (() => void) | null = null;

  const changed = () => opts.onChange?.();

  const clearTimer = () => {
    if (timer !== null) {
      env.clearTimeout(timer);
      timer = null;
    }
  };

  function schedule() {
    // one timer at a time, none while a poll is running, none while the tab is hidden
    if (!running || timer !== null || busy || !env.isVisible()) return;
    const base = pollDelay(env.now() - startedAt, opts);
    timer = env.setTimeout(() => void tick(), backoffDelay(base, failures, maxBackoff));
  }

  function giveUp() {
    gaveUp = true;
    stop();
  }

  async function tick() {
    timer = null;
    if (!running || busy || !env.isVisible()) return;
    busy = true;
    lastPollAt = env.now();
    const gen = generation;
    let result: R | undefined;
    let error: unknown;
    let failed = false;
    try {
      result = await opts.fetch();
    } catch (e) {
      failed = true;
      error = e;
    }
    busy = false;
    if (gen !== generation) {
      // stopped (and maybe restarted) while this poll was out: its answer is stale
      if (running) schedule();
      return;
    }
    if (failed) {
      failures++;
      if (failureKind(error) === 'fatal' || failures >= maxFailures) {
        giveUp();
        return;
      }
      schedule();
      return;
    }
    failures = 0;
    const current = opts.apply(result as R);
    if (!opts.isInFlight(current)) {
      stop();
      return;
    }
    schedule();
  }

  function onVisibility() {
    if (!running) return;
    if (!env.isVisible()) {
      clearTimer();
      return;
    }
    // back on screen: catch up right away, unless a poll only just ran (quick tab flicks must not hammer the server)
    if (timer !== null) clearTimer();
    if (busy) return;
    if (env.now() - lastPollAt < resumeGap) schedule();
    else void tick();
  }

  function start() {
    if (running) return;
    running = true;
    gaveUp = false;
    generation++;
    startedAt = env.now();
    failures = 0;
    unsubscribe = env.onVisibilityChange(onVisibility);
    schedule();
    changed();
  }

  function stop() {
    if (!running) return;
    running = false;
    generation++;
    clearTimer();
    unsubscribe?.();
    unsubscribe = null;
    changed();
  }

  async function refresh(): Promise<boolean> {
    if (busy) return false;
    busy = true;
    const gen = generation;
    try {
      const result = await opts.fetch();
      busy = false;
      const current = opts.apply(result);
      failures = 0;
      const wasGaveUp = gaveUp;
      gaveUp = false;
      if (opts.isInFlight(current)) {
        if (!running) start();
        else if (gen === generation) schedule();
      } else stop();
      if (wasGaveUp) changed();
      return true;
    } catch {
      busy = false;
      if (running && gen === generation) schedule();
      return false;
    }
  }

  return {
    sync(current) {
      if (opts.isInFlight(current)) {
        // a deliberate new in-flight value (an action, a page load) is worth another go after a give-up
        start();
      } else stop();
    },
    stop,
    refresh,
    get running() {
      return running;
    },
    get gaveUp() {
      return gaveUp;
    },
  };
}

export interface LivePollBatchOptions<R, C> extends PollTiming {
  fetch(id: string): Promise<R>;
  apply(id: string, result: R): C;
  isInFlight(current: C): boolean;
  env?: PollEnv;
  /** at most this many reads at once (default 4) */
  concurrency?: number;
  onChange?: () => void;
}

export interface LivePollBatch<C> {
  /** the rows currently on screen, by id: ONE shared timer polls every in-flight one, a few at a time */
  sync(rows: ReadonlyArray<{ id: string; value: C }>): void;
  stop(): void;
  refresh(): Promise<boolean>;
  /** ids that are in flight right now */
  readonly ids: string[];
  readonly running: boolean;
  readonly gaveUp: boolean;
}

/**
 * One timer for a whole page of rows. Each tick reads every in-flight row (at most `concurrency` at a time),
 * applies what came back, and stops when no row is in flight any more. It backs off / pauses / gives up exactly
 * like a single poller; a tick only counts as failed when EVERY read failed.
 */
export function createLivePollBatch<R, C>(opts: LivePollBatchOptions<R, C>): LivePollBatch<C> {
  const values = new Map<string, C>();
  const concurrency = Math.max(1, opts.concurrency ?? DEFAULT_CONCURRENCY);
  const inFlightIds = () => [...values].filter(([, v]) => opts.isInFlight(v)).map(([id]) => id);

  type Outcome = { id: string; ok: true; result: R } | { id: string; ok: false; error: unknown };

  const poller = createLivePoller<Outcome[], C[]>({
    ...opts,
    fetch: async () => {
      const ids = inFlightIds();
      const outcomes: Outcome[] = [];
      let next = 0;
      const worker = async () => {
        while (next < ids.length) {
          const id = ids[next++];
          try {
            outcomes.push({ id, ok: true, result: await opts.fetch(id) });
          } catch (error) {
            outcomes.push({ id, ok: false, error });
          }
        }
      };
      await Promise.all(Array.from({ length: Math.min(concurrency, ids.length) }, worker));
      // a tick only fails when EVERY read failed (one bad row must not slow the others down)
      const failed = outcomes.filter((o): o is Extract<Outcome, { ok: false }> => !o.ok);
      if (outcomes.length > 0 && failed.length === outcomes.length) throw failed[0].error;
      return outcomes;
    },
    apply: outcomes => {
      for (const o of outcomes) if (o.ok) values.set(o.id, opts.apply(o.id, o.result));
      return [...values.values()];
    },
    isInFlight: list => list.some(v => opts.isInFlight(v)),
  });

  return {
    sync(rows) {
      values.clear();
      for (const row of rows) values.set(row.id, row.value);
      poller.sync([...values.values()]);
    },
    stop() {
      poller.stop();
      values.clear();
    },
    refresh: () => poller.refresh(),
    get ids() {
      return poller.running ? inFlightIds() : [];
    },
    get running() {
      return poller.running;
    },
    get gaveUp() {
      return poller.gaveUp;
    },
  };
}
