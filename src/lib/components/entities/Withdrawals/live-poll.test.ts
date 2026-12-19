import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  BACKOFF_AFTER_MS,
  FAST_POLL_MS,
  SLOW_POLL_MS,
  createLivePollGroup,
  createLivePoller,
  pollDelay,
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

  it('keeps polling after a failed poll', async () => {
    const t = setup(call => (call === 1 ? new Error('network') : call < 4));
    t.poller.sync({ inFlight: true });
    await vi.advanceTimersByTimeAsync(30_000);
    expect(t.calls).toEqual([3_000, 6_000, 9_000, 12_000]);
    // the failed poll applied nothing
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

describe('createLivePollGroup', () => {
  it('runs one poller per in-flight id and stops the ones that leave the screen', async () => {
    const fake = fakeEnv();
    const fetched: string[] = [];
    const group = createLivePollGroup<Item, Item>({
      fetch: async id => {
        fetched.push(id);
        return { inFlight: true };
      },
      apply: (_id, r) => r,
      isInFlight: c => c.inFlight,
      env: fake.env,
    });
    group.sync([
      { id: 'a', value: { inFlight: true } },
      { id: 'b', value: { inFlight: true } },
      { id: 'a', value: { inFlight: true } },
    ]);
    expect(group.ids.sort()).toEqual(['a', 'b']);
    await vi.advanceTimersByTimeAsync(3_000);
    expect(fetched.sort()).toEqual(['a', 'b']);
    group.sync([{ id: 'b', value: { inFlight: true } }]);
    expect(group.ids).toEqual(['b']);
    await vi.advanceTimersByTimeAsync(3_000);
    expect(fetched.filter(i => i === 'a')).toHaveLength(1);
    expect(fetched.filter(i => i === 'b')).toHaveLength(2);
    group.stop();
    expect(group.ids).toEqual([]);
    expect(vi.getTimerCount()).toBe(0);
    expect(fake.listeners.size).toBe(0);
  });

  it('stops an id once its row is terminal', async () => {
    const fake = fakeEnv();
    const group = createLivePollGroup<Item, Item>({
      fetch: async () => ({ inFlight: false }),
      apply: (_id, r) => r,
      isInFlight: c => c.inFlight,
      env: fake.env,
    });
    group.sync([{ id: 'a', value: { inFlight: true } }]);
    await vi.advanceTimersByTimeAsync(3_000);
    expect(group.ids).toEqual([]);
    expect(vi.getTimerCount()).toBe(0);
  });
});
