import { getContext, onMount, setContext } from 'svelte';
import { writable } from 'svelte/store';
import type { WaitingObservations } from './waiting';

const OBSERVATIONS = Symbol('withdrawal-waiting-observations');

/** Keep the action notice and leg rows in agreement when a refresh remounts either one. */
export function provideWaitingObservations() {
  setContext<WaitingObservations>(OBSERVATIONS, new Map());
}

/** Local UI time, without network reads. No timer on the server or after completion. */
export function createWaitingClock() {
  const observations = getContext<WaitingObservations>(OBSERVATIONS) ?? new Map();
  const now = writable(Date.now());
  let mounted = false;
  let enabled = false;
  let timer: ReturnType<typeof setInterval> | undefined;
  const sync = () => {
    if (mounted && enabled && timer === undefined) timer = setInterval(() => now.set(Date.now()), 1000);
    if ((!mounted || !enabled) && timer !== undefined) {
      clearInterval(timer);
      timer = undefined;
    }
  };
  onMount(() => {
    mounted = true;
    sync();
    return () => {
      mounted = false;
      sync();
    };
  });
  return {
    now,
    observations,
    active: (value: boolean) => {
      if (value && !enabled) now.set(Date.now());
      enabled = value;
      sync();
    },
  };
}
