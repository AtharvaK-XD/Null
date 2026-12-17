import { useStore } from 'zustand';
import { useShallow } from 'zustand/react/shallow';
import { createNullStore, type NullState, type NullStore } from '@null/state';
import type { CommandPayloadInput, CommandType } from '@null/protocol';
import type { CommandResultWire } from '@null/relay';
import { useSession } from './session';

const empty = createNullStore();

/** Select from the mirrored core state. Return existing references, or use useNullShallow for arrays. */
export function useNull<T>(sel: (s: NullState) => T): T {
  const client = useSession((s) => s.client);
  return useStore(client?.store ?? empty, (s: NullStore) => sel(s.state));
}
export function useNullShallow<T extends object>(sel: (s: NullState) => T): T {
  const client = useSession((s) => s.client);
  return useStore(client?.store ?? empty, useShallow((s: NullStore) => sel(s.state)));
}

export function command<T extends CommandType>(type: T, payload: CommandPayloadInput<T>, opts?: { biometric?: boolean }): Promise<CommandResultWire> {
  const client = useSession.getState().client;
  if (!client) return Promise.resolve({ id: '', ok: false, error: { code: 'OFFLINE', message: 'Not paired.' } });
  return client.command(type, payload, opts);
}
