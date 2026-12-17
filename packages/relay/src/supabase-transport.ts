import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { RelayFrame } from '@null/crypto';
import { isFrame, type RelayConnector } from './transport';

export interface SupabaseRelayOptions {
  url: string;
  /** The project's anon/publishable key. Public by design; access is enforced by RLS. Never the service_role key. */
  anonKey: string;
  /** Storage for the anonymous session (secure storage on mobile). */
  storage?: { getItem(k: string): string | null | Promise<string | null>; setItem(k: string, v: string): void | Promise<void>; removeItem(k: string): void | Promise<void> };
}

const CHUNK = 96 * 1024;

/**
 * Supabase Realtime broadcast on private channels (`null:<room>`). Each install
 * signs in anonymously; RLS on realtime.messages (supabase/migrations) only lets
 * members of a vault join its channel. Frames larger than ~96 KB are chunked.
 */
export function supabaseConnector(opts: SupabaseRelayOptions): { connector: RelayConnector; client: SupabaseClient; userId: () => Promise<string> } {
  const client = createClient(opts.url, opts.anonKey, {
    auth: { persistSession: !!opts.storage, autoRefreshToken: true, ...(opts.storage ? { storage: opts.storage } : {}) },
  });

  const userId = async (): Promise<string> => {
    const { data } = await client.auth.getSession();
    if (data.session) return data.session.user.id;
    const r = await client.auth.signInAnonymously();
    if (r.error || !r.data.user) throw new Error(`Supabase anonymous sign-in failed: ${r.error?.message ?? 'no user'}`);
    return r.data.user.id;
  };

  const connector: RelayConnector = (room, h) => {
    const partial = new Map<string, { parts: string[]; got: number; at: number }>();
    let closed = false;
    h.onStatus?.('connecting');
    const channel = client.channel(`null:${room}`, { config: { private: true, broadcast: { self: false, ack: false } } });

    channel
      .on('broadcast', { event: 'frame' }, ({ payload }) => {
        if (isFrame(payload)) h.onFrame(payload);
      })
      .on('broadcast', { event: 'chunk' }, ({ payload }) => {
        const p = payload as { id: string; i: number; n: number; d: string };
        if (typeof p?.id !== 'string' || p.n > 400 || p.i >= p.n) return;
        const e = partial.get(p.id) ?? { parts: new Array<string>(p.n), got: 0, at: Date.now() };
        if (e.parts[p.i] === undefined) e.got++;
        e.parts[p.i] = p.d;
        partial.set(p.id, e);
        if (e.got === p.n) {
          partial.delete(p.id);
          try {
            const f = JSON.parse(e.parts.join('')) as unknown;
            if (isFrame(f)) h.onFrame(f);
          } catch {
            /* corrupt reassembly: drop */
          }
        }
        for (const [k, v] of partial) if (Date.now() - v.at > 60_000) partial.delete(k);
      });

    void userId()
      .then(async () => {
        const { data } = await client.auth.getSession();
        if (data.session) await client.realtime.setAuth(data.session.access_token);
        if (closed) return;
        channel.subscribe((status, err) => {
          if (status === 'SUBSCRIBED') h.onStatus?.('online');
          else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') h.onStatus?.('offline', err?.message ?? status);
          else if (status === 'CLOSED') h.onStatus?.('offline');
        });
      })
      .catch((e: unknown) => h.onStatus?.('offline', String(e)));

    return {
      send(frame: RelayFrame) {
        const json = JSON.stringify(frame);
        if (json.length <= CHUNK) {
          void channel.send({ type: 'broadcast', event: 'frame', payload: frame });
          return;
        }
        const id = Math.random().toString(36).slice(2) + Date.now().toString(36);
        const n = Math.ceil(json.length / CHUNK);
        for (let i = 0; i < n; i++) void channel.send({ type: 'broadcast', event: 'chunk', payload: { id, i, n, d: json.slice(i * CHUNK, (i + 1) * CHUNK) } });
      },
      close() {
        closed = true;
        void client.removeChannel(channel);
      },
    };
  };

  return { connector, client, userId };
}
