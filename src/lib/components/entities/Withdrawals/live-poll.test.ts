import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  BACKOFF_AFTER_MS,
  FAST_POLL_MS,
  SLOW_POLL_MS,
  backoffDelay,
  createLivePollBatch,
  createLivePoller,
  failureKind,
  pollDelay,
  type LivePoller,
  type PollEnv,
} from './live-poll';

/** a fake environment on top of vitest's fake timers, with a tab we can hide and show */
function fakeEnv() {
  const listeners = new Set<() => void>();
  let visible = true;
  const env: PollEnv = {
    setTimeout: (fn, ms) => setTimeout(fn, ms),
    clearTimeout: handle => clearTimeout(handle as ReturnType<typeof setTimeout>),
    now: () => Date.now(),
    isVisible: () => visible,
    onVisibilityChange: cb => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
  };
  return {
    env,
    listeners,
    setVisible(v: boolean) {
      visible = v;
      for (const cb of listeners) cb();
    },
  };
}

type Item = { inFlight: boolean };

/** a poller whose fetch records when it ran and whose result is `{inFlight}` from a script */
function setup(script: (call: number) => boolean | Error = () => true) {
  const fake = fakeEnv();
  const calls: number[] = [];
  const applied: Item[] = [];
  const poller = createLivePoller<Item, Item>({
    fetch: async () => {
      calls.push(Date.now());
      const next = script(calls.length);
      if (next instanceof Error) throw next;
      return { inFlight: next };
    },
    apply: r => {
      applied.push(r);
      return r;
    },
    isInFlight: c => c.inFlight,
    env: fake.env,
  });
  return { ...fake, poller, calls, applied };
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(0);
});
afterEach(() => {
  vi.useRealTimers();
});

describe('pollDelay', () => {
  it('is 3 s for the first minute and 10 s after', () => {
    expect(pollDelay(0)).toBe(FAST_POLL_MS);
    expect(pollDelay(BACKOFF_AFTER_MS - 1)).toBe(3_000);
    expect(pollDelay(BACKOFF_AFTER_MS)).toBe(SLOW_POLL_MS);
    expect(pollDelay(10 * BACKOFF_AFTER_MS)).toBe(10_000);
  });
});

describe('createLivePoller', () => {
  it('does nothing while the withdrawal is not in flight', async () => {
    const t = setup();
    t.poller.sync({ inFlight: false });
    expect(t.poller.running).toBe(false);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(t.calls).toEqual([]);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('starts when in flight: first poll after 3 s, not before', async () => {
    const t = setup();
    t.poller.sync({ inFlight: true });
    expect(t.poller.running).toBe(true);
    await vi.advanceTimersByTimeAsync(2_999);
    expect(t.calls).toEqual([]);
    await vi.advanceTimersByTimeAsync(1);
    expect(t.calls).toEqual([3_000]);
    t.poller.stop();
  });

  it('syncing again while running does not add a second timer or a second poller', async () => {
    const t = setup();
    t.poller.sync({ inFlight: true });
    t.poller.sync({ inFlight: true });
    t.poller.sync({ inFlight: true });
    expect(vi.getTimerCount()).toBe(1);
    await vi.advanceTimersByTimeAsync(3_000);
    expect(t.calls).toHaveLength(1);
    t.poller.stop();
  });

  it('stops as soon as a poll comes back terminal', async () => {
    const t = setup(call => call < 3);
    t.poller.sync({ inFlight: true });
    await vi.advanceTimersByTimeAsync(60_000);
    expect(t.calls).toEqual([3_000, 6_000, 9_000]);
    expect(t.poller.running).toBe(false);
    expect(vi.getTimerCount()).toBe(0);
    expect(t.listeners.size).toBe(0);
  });

  it('stops when the current value turns terminal (an action finished it)', async () => {
    const t = setup();
    t.poller.sync({ inFlight: true });
    await vi.advanceTimersByTimeAsync(3_000);
    t.poller.sync({ inFlight: false });
    expect(t.poller.running).toBe(false);
    await vi.advanceTimersByTimeAsync(30_000);
    expect(t.calls).toHaveLength(1);
  });

  it('polls every 3 s for the first minute, then backs off to every 10 s', async () => {
    const t = setup();
    t.poller.sync({ inFlight: true });
    await vi.advanceTimersByTimeAsync(90_000);
    const gaps = t.calls.slice(1).map((c, i) => c - t.calls[i]);
    // 3 s, 3 s, … up to and including the poll at 60 s; 10 s from then on
    expect(t.calls[0]).toBe(3_000);
    expect(t.calls).toContain(60_000);
    expect(gaps.slice(0, 19).every(g => g === 3_000)).toBe(true);
    expect(gaps.slice(19)).toEqual([10_000, 10_000, 10_000]);
    expect(t.calls.slice(-3)).toEqual([70_000, 80_000, 90_000]);
    t.poller.stop();
  });

  it('pauses while the tab is hidden and polls right away when it is visible again', async () => {
    const t = setup();
    t.poller.sync({ inFlight: true });
    await vi.advanceTimersByTimeAsync(3_000);
    expect(t.calls).toHaveLength(1);
    t.setVisible(false);
    expect(vi.getTimerCount()).toBe(0);
    await vi.advanceTimersByTimeAsync(120_000);
    expect(t.calls).toHaveLength(1);
    t.setVisible(true);
    await vi.advanceTimersByTimeAsync(0);
    expect(t.calls).toHaveLength(2);
    expect(t.calls[1]).toBe(123_000);
    // and it carries on from there (past the first minute, so on the slow interval)
    await vi.advanceTimersByTimeAsync(SLOW_POLL_MS);
    expect(t.calls).toHaveLength(3);
    t.poller.stop();
  });

  it('does not poll at all when it starts in a hidden tab, until the tab is shown', async () => {
    const t = setup();
    t.setVisible(false);
    t.poller.sync({ inFlight: true });
    await vi.advanceTimersByTimeAsync(30_000);
    expect(t.calls).toEqual([]);
    t.setVisible(true);
    await vi.advanceTimersByTimeAsync(0);
    expect(t.calls).toHaveLength(1);
    t.poller.stop();
  });

  it('never overlaps: a slow poll holds the next one back', async () => {
    const fake = fakeEnv();
    let running = 0;
    let maxRunning = 0;
    let started = 0;
    const releases: (() => void)[] = [];
    const poller = createLivePoller<Item, Item>({
      fetch: () => {
        started++;
        running++;
        maxRunning = Math.max(maxRunning, running);
        return new Promise<Item>(resolve => {
          releases.push(() => {
            running--;
            resolve({ inFlight: true });
          });
        });
      },
      apply: r => r,
      isInFlight: c => c.inFlight,
      env: fake.env,
    });
    poller.sync({ inFlight: true });
    await vi.advanceTimersByTimeAsync(30_000);
    expect(started).toBe(1);
    // coming back to the tab while a poll is out does not start a second one either
    fake.setVisible(false);
    fake.setVisible(true);
    await vi.advanceTimersByTimeAsync(0);
    expect(started).toBe(1);
    releases[0]();
    await vi.advanceTimersByTimeAsync(3_000);
    expect(started).toBe(2);
    expect(maxRunning).toBe(1);
    poller.stop();
  });

  it('cleans up on stop: no timers, no listeners, and a late answer is thrown away', async () => {
    const fake = fakeEnv();
    let release: (v: Item) => void = () => {};
    const apply = vi.fn((r: Item) => r);
    const poller = createLivePoller<Item, Item>({
      fetch: () => new Promise<Item>(resolve => (release = resolve)),
      apply,
      isInFlight: c => c.inFlight,
      env: fake.env,
    });
    poller.sync({ inFlight: true });
    expect(fake.listeners.size).toBe(1);
    await vi.advanceTimersByTimeAsync(3_000);
    poller.stop();
    expect(poller.running).toBe(false);
    expect(fake.listeners.size).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
    release({ inFlight: true });
    await vi.advanceTimersByTimeAsync(60_000);
    expect(apply).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('keeps polling after a failed poll (a little later), and applies nothing for it', async () => {
    const t = setup(call => (call === 1 ? new Error('network') : call < 4));
    t.poller.sync({ inFlight: true });
    await vi.advanceTimersByTimeAsync(30_000);
    // the failure doubles the next wait (3 s → 6 s); the good polls are back to 3 s
    expect(t.calls).toEqual([3_000, 9_000, 12_000, 15_000]);
    expect(t.applied).toHaveLength(3);
    expect(t.poller.running).toBe(false);
  });

  it('can start again after it stopped', async () => {
    const t = setup(call => call !== 1);
    t.poller.sync({ inFlight: true });
    await vi.advanceTimersByTimeAsync(3_000);
    expect(t.poller.running).toBe(false);
    t.poller.sync({ inFlight: true });
    expect(t.poller.running).toBe(true);
    await vi.advanceTimersByTimeAsync(3_000);
    expect(t.calls).toEqual([3_000, 6_000]);
    t.poller.stop();
  });
});

describe('failures: backoff, fatal 4xx, give up', () => {
  const http = (status: number) => Object.assign(new Error(`http ${status}`), { status });

  it('classifies failures: 4xx (except 408 / 429) is fatal, everything else is worth a retry', () => {
    for (const s of [400, 401, 403, 404, 410, 422]) expect(failureKind(http(s))).toBe('fatal');
    for (const s of [408, 429, 500, 502, 503, 504]) expect(failureKind(http(s))).toBe('retry');
    expect(failureKind(new Error('network'))).toBe('retry');
    expect(failureKind({ response: { status: 403 } })).toBe('fatal');
    expect(failureKind(undefined)).toBe('retry');
  });

  it('doubles the wait after every failure, capped at 60 s', () => {
    expect([0, 1, 2, 3, 4, 5, 6].map(n => backoffDelay(3_000, n))).toEqual([
      3_000, 6_000, 12_000, 24_000, 48_000, 60_000, 60_000,
    ]);
    expect(backoffDelay(10_000, 3)).toBe(60_000);
  });

  it('backs off 3 → 6 → 12 → 24 s on 5xx / network errors and goes back to normal after one good poll', async () => {
    const t = setup(call => (call <= 3 ? http(503) : call === 4 ? true : call === 5 ? true : false));
    t.poller.sync({ inFlight: true });
    await vi.advanceTimersByTimeAsync(120_000);
    // 3 s, then +6 s, +12 s, +24 s (the 4th poll is the first good one), then back to 3 s
    expect(t.calls.slice(0, 5)).toEqual([3_000, 9_000, 21_000, 45_000, 48_000]);
    expect(t.poller.gaveUp).toBe(false);
  });

  it('stops at once on a 401 / 403 / 404 and says it gave up', async () => {
    for (const status of [401, 403, 404]) {
      const t = setup(() => http(status));
      t.poller.sync({ inFlight: true });
      await vi.advanceTimersByTimeAsync(120_000);
      expect(t.calls).toHaveLength(1);
      expect(t.poller.running).toBe(false);
      expect(t.poller.gaveUp).toBe(true);
      expect(vi.getTimerCount()).toBe(0);
      expect(t.listeners.size).toBe(0);
    }
  });

  it('keeps retrying 408 / 429', async () => {
    const t = setup(call => (call === 1 ? http(429) : call === 2 ? http(408) : true));
    t.poller.sync({ inFlight: true });
    await vi.advanceTimersByTimeAsync(40_000);
    expect(t.calls.length).toBeGreaterThan(3);
    expect(t.poller.gaveUp).toBe(false);
    t.poller.stop();
  });

  it('gives up after 10 failures in a row', async () => {
    const t = setup(() => new Error('network'));
    t.poller.sync({ inFlight: true });
    await vi.advanceTimersByTimeAsync(60 * 60_000);
    expect(t.calls).toHaveLength(10);
    expect(t.poller.gaveUp).toBe(true);
    expect(t.poller.running).toBe(false);
    // 3, +6, +12, +24, +48, then 60 s each
    expect(t.calls.slice(0, 6)).toEqual([3_000, 9_000, 21_000, 45_000, 93_000, 153_000]);
  });

  it('a good poll resets the count: failures that are not in a row never give up', async () => {
    const t = setup(call => (call % 3 === 0 ? true : new Error('network')));
    t.poller.sync({ inFlight: true });
    await vi.advanceTimersByTimeAsync(30 * 60_000);
    expect(t.calls.length).toBeGreaterThan(10);
    expect(t.poller.gaveUp).toBe(false);
    t.poller.stop();
  });

  it('reports every change through onChange, and "Refresh now" (refresh) resumes a poller that gave up', async () => {
    const fake = fakeEnv();
    let fail = true;
    const changes: string[] = [];
    const poller: LivePoller<Item> = createLivePoller<Item, Item>({
      fetch: async () => {
        if (fail) throw http(404);
        return { inFlight: true };
      },
      apply: r => r,
      isInFlight: c => c.inFlight,
      env: fake.env,
      onChange: () => changes.push(`${poller.running}/${poller.gaveUp}`),
    });
    poller.sync({ inFlight: true });
    await vi.advanceTimersByTimeAsync(3_000);
    expect(poller.gaveUp).toBe(true);
    expect(changes.at(-1)).toBe('false/true');
    // the manual read still fails: nothing changes
    expect(await poller.refresh()).toBe(false);
    expect(poller.gaveUp).toBe(true);
    // it works now: polling resumes and the flag clears
    fail = false;
    expect(await poller.refresh()).toBe(true);
    expect(poller.gaveUp).toBe(false);
    expect(poller.running).toBe(true);
    expect(changes.at(-1)).toBe('true/false');
    poller.stop();
  });

  it('does not run a manual read on top of a poll that is out', async () => {
    const fake = fakeEnv();
    let started = 0;
    const poller = createLivePoller<Item, Item>({
      fetch: () => {
        started++;
        return new Promise<Item>(() => {});
      },
      apply: r => r,
      isInFlight: c => c.inFlight,
      env: fake.env,
    });
    poller.sync({ inFlight: true });
    await vi.advanceTimersByTimeAsync(3_000);
    expect(started).toBe(1);
    expect(await poller.refresh()).toBe(false);
    expect(started).toBe(1);
    poller.stop();
  });
});

describe('quick tab flicks', () => {
  it('does not poll again at once if the last poll was less than 2 s ago; it waits for the normal timer instead', async () => {
    const t = setup();
    t.poller.sync({ inFlight: true });
    await vi.advanceTimersByTimeAsync(3_000);
    expect(t.calls).toEqual([3_000]);
    await vi.advanceTimersByTimeAsync(1_000);
    t.setVisible(false);
    t.setVisible(true);
    await vi.advanceTimersByTimeAsync(0);
    // 1 s after the last poll: no immediate extra poll
    expect(t.calls).toEqual([3_000]);
    await vi.advanceTimersByTimeAsync(3_000);
    expect(t.calls).toHaveLength(2);
    t.poller.stop();
  });

  it('polls at once when the last poll was 2 s or more ago', async () => {
    const t = setup();
    t.poller.sync({ inFlight: true });
    await vi.advanceTimersByTimeAsync(3_000);
    t.setVisible(false);
    await vi.advanceTimersByTimeAsync(2_000);
    t.setVisible(true);
    await vi.advanceTimersByTimeAsync(0);
    expect(t.calls).toHaveLength(2);
    t.poller.stop();
  });
});

describe('createLivePollBatch (one shared timer per page)', () => {
  const batch = (over: { concurrency?: number; fetch?: (id: string) => Promise<Item> } = {}) => {
    const fake = fakeEnv();
    const fetched: string[] = [];
    let running = 0;
    let maxRunning = 0;
    const b = createLivePollBatch<Item, Item>({
      fetch:
        over.fetch ??
        (async id => {
          fetched.push(id);
          running++;
          maxRunning = Math.max(maxRunning, running);
          await new Promise(r => setTimeout(r, 100));
          running--;
          return { inFlight: true };
        }),
      apply: (_id, r) => r,
      isInFlight: c => c.inFlight,
      env: fake.env,
      concurrency: over.concurrency,
    });
    return { ...fake, b, fetched, max: () => maxRunning };
  };
  const rows = (...ids: string[]) => ids.map(id => ({ id, value: { inFlight: true } }));

  it('uses ONE timer for every in-flight row and reads them at most 4 at a time', async () => {
    const t = batch();
    t.b.sync(rows('a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i', 'j'));
    expect(vi.getTimerCount()).toBe(1);
    await vi.advanceTimersByTimeAsync(3_000);
    await vi.advanceTimersByTimeAsync(1_000);
    expect([...t.fetched].sort()).toEqual(['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i', 'j']);
    expect(t.max()).toBe(4);
    t.b.stop();
    expect(vi.getTimerCount()).toBe(0);
    expect(t.listeners.size).toBe(0);
  });

  it('keeps the 3 s → 10 s backoff for the whole page', async () => {
    const seen: string[] = [];
    const t = batch({
      fetch: async id => {
        seen.push(id);
        return { inFlight: true };
      },
    });
    t.b.sync(rows('a'));
    await vi.advanceTimersByTimeAsync(90_000);
    // 3 s up to the minute (20 reads), then 10 s (3 more by 90 s)
    expect(seen).toHaveLength(23);
    t.b.stop();
  });

  it('pauses in a hidden tab', async () => {
    const t = batch();
    t.b.sync(rows('a', 'b'));
    await vi.advanceTimersByTimeAsync(3_200);
    expect(t.fetched).toHaveLength(2);
    t.setVisible(false);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(t.fetched).toHaveLength(2);
    t.setVisible(true);
    await vi.advanceTimersByTimeAsync(200);
    expect(t.fetched).toHaveLength(4);
    t.b.stop();
  });

  it('stops reading rows that left the page, and stops entirely when none is in flight', async () => {
    const t = batch({
      fetch: async id => {
        t.fetched.push(id);
        return { inFlight: id !== 'a' };
      },
    });
    t.b.sync(rows('a', 'b'));
    await vi.advanceTimersByTimeAsync(3_000);
    // 'a' came back terminal: only 'b' is read from now on
    expect(t.b.ids).toEqual(['b']);
    await vi.advanceTimersByTimeAsync(3_000);
    expect(t.fetched.filter(i => i === 'a')).toHaveLength(1);
    expect(t.fetched.filter(i => i === 'b')).toHaveLength(2);
    t.b.sync([]);
    expect(t.b.running).toBe(false);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('one failing row does not fail the tick, but every row failing does (backoff / give up)', async () => {
    const fail = Object.assign(new Error('nope'), { status: 404 });
    const some = batch({ fetch: async id => (id === 'a' ? Promise.reject(fail) : { inFlight: true }) });
    some.b.sync(rows('a', 'b'));
    await vi.advanceTimersByTimeAsync(10_000);
    expect(some.b.running).toBe(true);
    expect(some.b.gaveUp).toBe(false);
    some.b.stop();
    const all = batch({ fetch: () => Promise.reject(fail) });
    all.b.sync(rows('a', 'b'));
    await vi.advanceTimersByTimeAsync(10_000);
    expect(all.b.running).toBe(false);
    expect(all.b.gaveUp).toBe(true);
  });
});
