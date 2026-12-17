import type { CommandPayloadInput, CommandType, NullEvent, WireResult, WireToClient, WireToCore } from '@null/protocol';
import { createNullStore, type NullState } from '@null/state';

export interface Snapshot {
  state: NullState;
  workspaces: { id: string; name: string; path: string; testCommand: string | null }[];
  settings: Record<string, unknown>;
  models: unknown[];
}

type Listener = (events: NullEvent[]) => void;

/**
 * One connection to the core: an Electron MessagePort in the desktop app, or
 * the loopback WebSocket bridge (`null-core --ws`) in a plain browser.
 */
export class CoreBridge {
  readonly store = createNullStore();
  snapshot: Snapshot | null = null;
  status: 'connecting' | 'online' | 'offline' = 'connecting';
  private sendRaw: ((m: WireToCore) => void) | null = null;
  private pending = new Map<string, (r: WireResult) => void>();
  private listeners = new Set<Listener>();
  private statusListeners = new Set<() => void>();

  connect(): void {
    if ((window as unknown as { nullDesktop?: { isElectron?: boolean } }).nullDesktop?.isElectron) this.connectPort();
    else this.connectWs();
  }

  private connectPort(): void {
    window.addEventListener('message', (e: MessageEvent) => {
      if (e.source !== window || e.data !== 'null:port' || !e.ports[0]) return;
      const port = e.ports[0];
      port.onmessage = (m) => this.onMessage(m.data as WireToClient);
      port.start();
      this.sendRaw = (m) => port.postMessage(m);
    });
  }

  private connectWs(attempt = 0): void {
    const q = new URLSearchParams(location.search);
    const port = q.get('ws') ?? '7700';
    // The dev token is passed in the URL fragment so it is not sent in requests or logged by the dev server.
    const token = new URLSearchParams(location.hash.slice(1)).get('token') ?? q.get('token') ?? '';
    const ws = new WebSocket(`ws://127.0.0.1:${port}`);
    ws.onopen = () => {
      ws.send(JSON.stringify({ kind: 'auth', token } satisfies WireToCore));
      this.sendRaw = (m) => ws.send(JSON.stringify(m));
    };
    ws.onmessage = (m) => this.onMessage(JSON.parse(String(m.data)) as WireToClient);
    ws.onclose = () => {
      this.sendRaw = null;
      this.setStatus('offline');
      setTimeout(() => this.connectWs(attempt + 1), Math.min(5000, 500 * 2 ** attempt));
    };
  }

  private onMessage(m: WireToClient): void {
    if (m.kind === 'hello') {
      this.snapshot = m.snapshot as Snapshot;
      this.store.getState().replace(this.snapshot.state);
      this.setStatus('online');
    } else if (m.kind === 'events') {
      const cur = this.store.getState().state.seq;
      const fresh = m.events.filter((e) => e.seq > cur);
      if (fresh.length && fresh[0] && fresh[0].seq !== cur + 1) {
        // Gap: ask for a fresh snapshot rather than applying out of order.
        this.sendRaw?.({ kind: 'resync', sinceSeq: cur });
        return;
      }
      if (fresh.length) this.store.getState().apply(fresh);
      for (const l of this.listeners) l(fresh);
    } else if (m.kind === 'result') {
      this.pending.get(m.id)?.(m.result);
      this.pending.delete(m.id);
    }
  }

  private setStatus(s: CoreBridge['status']): void {
    this.status = s;
    for (const l of this.statusListeners) l();
  }

  onStatus(fn: () => void): () => void {
    this.statusListeners.add(fn);
    return () => this.statusListeners.delete(fn);
  }

  onEvents(fn: Listener): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  command<T extends CommandType>(type: T, payload: CommandPayloadInput<T>): Promise<WireResult> {
    const send = this.sendRaw;
    if (!send) return Promise.resolve({ ok: false, error: { code: 'OFFLINE', message: 'core not connected' } });
    const id = crypto.randomUUID();
    return new Promise((resolve) => {
      this.pending.set(id, resolve);
      send({ kind: 'command', id, type, payload });
      setTimeout(() => {
        if (this.pending.delete(id)) resolve({ ok: false, error: { code: 'TIMEOUT', message: 'no reply from core' } });
      }, 30_000);
    });
  }

  /** Refresh the workspace/settings part of the snapshot. */
  async refresh(): Promise<void> {
    const r = await this.command('snapshot.get', {});
    if (r.ok && r.data) this.snapshot = r.data as Snapshot;
  }
}

export const bridge = new CoreBridge();
