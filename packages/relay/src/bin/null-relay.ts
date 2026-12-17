#!/usr/bin/env node
/**
 * Self-hosted Null relay.  null-relay [--port 7800] [--host 0.0.0.0]
 * Put it behind TLS (wss://) when it is reachable from the internet.
 */
import { createRelayServer } from '../server';

const arg = (n: string): string | undefined => {
  const i = process.argv.indexOf(n);
  return i >= 0 ? process.argv[i + 1] : undefined;
};
const port = Number(arg('--port') ?? process.env.PORT ?? 7800);
const srv = createRelayServer({ port, host: arg('--host') ?? '0.0.0.0' });
console.log(`null-relay listening on :${port}`);
setInterval(() => {
  const s = srv.stats();
  if (process.argv.includes('--verbose')) console.log(`rooms ${s.rooms} peers ${s.peers}`);
}, 60_000);
process.on('SIGTERM', () => void srv.close().then(() => process.exit(0)));
process.on('SIGINT', () => void srv.close().then(() => process.exit(0)));
