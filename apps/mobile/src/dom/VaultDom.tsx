'use dom';

import { useEffect, useMemo } from 'react';
import type { DOMProps } from 'expo/dom';
import { VaultScene } from '@null/scene';
import { createNullStore, type NullState } from '@null/state';

/**
 * The 3D vault, shared with the desktop (@null/scene). On iOS/Android this runs
 * in a WebView as an Expo DOM component; on web it renders inline. State arrives
 * as a throttled, slimmed snapshot (no transcripts) to keep the bridge cheap.
 */
export default function VaultDom({
  state,
  shot,
  quality,
  onSelectRun,
}: {
  state: NullState;
  shot: string;
  quality: 'low' | 'medium' | 'high';
  onSelectRun: (runId: string | null) => Promise<void>;
  dom?: DOMProps;
}) {
  const store = useMemo(() => createNullStore(), []);
  useEffect(() => {
    store.getState().replace(state);
  }, [store, state]);
  return (
    <div style={{ position: 'absolute', inset: 0, overflow: 'hidden', background: '#050506', touchAction: 'none' }}>
      <VaultScene store={store} quality={quality} shot={shot} onSelectRun={(id) => void onSelectRun(id)} />
    </div>
  );
}
