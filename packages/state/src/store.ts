import { createStore, type StoreApi } from 'zustand/vanilla';
import type { NullEvent } from '@null/protocol';
import { initialState, reduce } from './reducer';
import type { NullState } from './types';

export interface NullStore {
  state: NullState;
  apply(events: readonly NullEvent[]): void;
  replace(state: NullState): void;
}

/**
 * Vanilla zustand store. React and 3D read it via `useStore(store, selector)`
 * for structural changes and `store.getState().state` inside `useFrame` for
 * high-frequency values (no React re-render per token).
 */
export function createNullStore(seed?: NullState): StoreApi<NullStore> {
  return createStore<NullStore>((set) => ({
    state: seed ?? initialState(),
    apply: (events) => set((cur) => ({ state: reduce(cur.state, events) })),
    replace: (state) => set({ state }),
  }));
}
