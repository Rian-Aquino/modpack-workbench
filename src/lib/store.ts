import { useSyncExternalStore } from 'react';

/** Version counter + listeners: each cache module uses one to tell screens that something changed. */
export function createStore() {
  let version = 0;
  const listeners = new Set<() => void>();
  const subscribe = (l: () => void) => {
    listeners.add(l);
    return () => void listeners.delete(l);
  };
  return {
    bump() {
      version++;
      listeners.forEach((l) => l());
    },
    useVersion: () => useSyncExternalStore(subscribe, () => version),
  };
}
