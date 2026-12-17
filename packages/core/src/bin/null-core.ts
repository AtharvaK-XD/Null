#!/usr/bin/env node
/**
 * Headless Null core (master prompt §24.9). Prints a live summary; drive it with --scenario for demos.
 *   tsx src/bin/null-core.ts [--data-dir DIR] [--sim] [--scenario NAME] [--speed N]
 */
import { fmtTokens, STATE_STYLE } from '@null/protocol';
import { liveRuns, pendingApprovals } from '@null/state';
import { randomBytes } from 'node:crypto';
import { NullCore, defaultDataDir } from '../core';
import { startWsBridge } from '../transport/ws-bridge';

const arg = (name: string): string | undefined => {
  const i = process.argv.indexOf(name);
  return i >= 0 ? process.argv[i + 1] : undefined;
};

const core = new NullCore({
  dataDir: arg('--data-dir') ?? defaultDataDir(),
  version: '0.1.0',
  forceSim: process.argv.includes('--sim'),
  simSpeed: Number(arg('--speed') ?? 1),
});
await core.start();
const caps = core.capabilities();
for (const [p, c] of caps) console.log(`${p.padEnd(12)} ${c.installed ? `✓ ${c.version ?? ''}` : '✗ not installed'}${c.installed && !c.headless ? ' (no headless mode)' : ''}`);

const wsPort = arg('--ws');
if (wsPort) {
  // Token from env (so a dev launcher can pass it to the renderer) or random.
  const token = process.env.NULL_WS_TOKEN ?? randomBytes(24).toString('base64url');
  const b = startWsBridge(core, { port: Number(wsPort), token });
  console.log(`ws bridge on ws://127.0.0.1:${b.port}${process.env.NULL_WS_TOKEN ? '' : `  token=${token}`}`);
}

const scenario = arg('--scenario');
if (scenario) console.log(await core.command('sim.scenario', { scenario, speed: Number(arg('--speed') ?? 1) }));

const autoApprove = process.argv.includes('--auto-approve');
const quiet = process.argv.includes('--quiet');
setInterval(() => {
  const s = core.bus.getState();
  const live = liveRuns(s);
  const lines = live.map((r) => `  ${STATE_STYLE[r.state].badge} ${r.agentName.padEnd(14)} ${r.state.padEnd(18)} ${fmtTokens(r.usage.inputTokens + r.usage.outputTokens + r.usage.cacheReadTokens + r.usage.cacheWriteTokens).padStart(7)}  ${r.progress?.message ?? ''}`);
  if (!quiet) console.log(`\n[${new Date().toLocaleTimeString()}] live ${live.length} · approvals ${pendingApprovals(s).length} · tokens ${fmtTokens(s.ledger.totalTokens)}\n${lines.join('\n')}`);
  if (autoApprove) for (const a of pendingApprovals(s)) void core.command('approval.resolve', { approvalId: a.id, decision: 'allow' });
}, 2000);

const shutdown = async (): Promise<void> => {
  await core.stop('signal');
  process.exit(0);
};
process.on('SIGINT', () => void shutdown());
process.on('SIGTERM', () => void shutdown());
