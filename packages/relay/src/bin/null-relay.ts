#!/usr/bin/env node
/**
 * Self-hosted Null relay.  null-relay [--port 7800] [--host 0.0.0.0] [--quiet]
 * Put it behind TLS (wss://) when it is reachable from the internet.
 * Logs connections (IP and room size only; never room ids or message contents).
 */
import { createRelayServer } from '../server';

const arg = (n: string): string | undefined => {
  const i = process.argv.indexOf(n);
  return i >= 0 ? process.argv[i + 1] : undefined;
};
const quiet = process.argv.includes('--quiet');
const port = Number(arg('--port') ?? process.env.PORT ?? 7800);
const stamp = () => new Date().toLocaleTimeString();
const srv = createRelayServer({
  port,
  host: arg('--host') ?? '0.0.0.0',
  onEvent: (e) => {
    if (quiet) return;
    if (e.type === 'connect') console.log(`${stamp()}  connect  ${e.ip}`);
    else if (e.type === 'join') console.log(`${stamp()}  join     ${e.ip}  (${e.peers} in room)`);
    else if (e.type === 'leave') console.log(`${stamp()}  leave    ${e.ip}  (${e.peers} left in room)`);
    else console.log(`${stamp()}  reject   ${e.ip}  ${e.reason}`);
  },
});
srv.ready.then(
  (s) => console.log(`null-relay listening on :${s.port}`),
  (e: NodeJS.ErrnoException) => {
    console.error(e.code === 'EADDRINUSE' ? `Port ${port} is already in use. Is another null-relay (or Null's built-in relay) running?` : e.message);
    process.exit(1);
  },
);
process.on('SIGTERM', () => void srv.close().then(() => process.exit(0)));
process.on('SIGINT', () => void srv.close().then(() => process.exit(0)));
