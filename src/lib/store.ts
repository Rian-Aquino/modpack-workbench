import { useSyncExternalStore } from 'react';

/** Contador de versão + listeners: cada módulo de cache usa um para avisar as telas que algo mudou. */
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
