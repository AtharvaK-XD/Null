import { createContext, useContext } from 'react';
import type { StoreApi } from 'zustand/vanilla';
import { useStore } from 'zustand';
import { useShallow } from 'zustand/react/shallow';
import type { NullStore, NullState } from '@null/state';
import type { QualityTier } from './quality';

export interface SceneApi {
  store: StoreApi<NullStore>;
  tier: QualityTier;
  selectedRunId: string | null;
  onSelectRun: (runId: string | null) => void;
  onSelectAgent: (agentId: string) => void;
  onSelectCore: () => void;
  reducedMotion: boolean;
  shot: string;
}

export const SceneContext = createContext<SceneApi | null>(null);

export function useScene(): SceneApi {
  const c = useContext(SceneContext);
  if (!c) throw new Error('SceneContext missing');
  return c;
}

/** Structural subscription (re-renders on change). Use sparingly in 3D. */
export function useNull<T>(selector: (s: NullState) => T): T {
  const { store } = useScene();
  return useStore(store, (s) => selector(s.state));
}

/** Read the latest state without subscribing — for useFrame loops. */
export function useNullRef(): () => NullState {
  const { store } = useScene();
  return () => store.getState().state;
}

/** Shallow array equality for id lists. */
export const sameIds = (a: string[], b: string[]): boolean => a.length === b.length && a.every((x, i) => x === b[i]);

/** Subscription for selectors that build arrays/objects (shallow-compared). */
export function useNullShallow<T extends object>(selector: (s: NullState) => T): T {
  const { store } = useScene();
  return useStore(store, useShallow((s: NullStore) => selector(s.state)));
}
