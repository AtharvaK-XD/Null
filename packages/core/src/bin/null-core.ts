#!/usr/bin/env node
/**
 * Headless Null core (master prompt §24.9). Prints a live summary; drive it with --scenario for demos.
 *   tsx src/bin/null-core.ts [--data-dir DIR] [--sim] [--scenario NAME] [--speed N]
 */
import { fmtTokens, STATE_STYLE } from '@null/protocol';
import { liveRuns, pendingApprovals } from '@null/state';
import { NullCore, defaultDataDir } from '../core';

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

const scenario = arg('--scenario');
if (scenario) console.log(await core.command('sim.scenario', { scenario, speed: Number(arg('--speed') ?? 1) }));

const autoApprove = process.argv.includes('--auto-approve');
setInterval(() => {
  const s = core.bus.getState();
  const live = liveRuns(s);
  const lines = live.map((r) => `  ${STATE_STYLE[r.state].badge} ${r.agentName.padEnd(14)} ${r.state.padEnd(18)} ${fmtTokens(r.usage.inputTokens + r.usage.outputTokens + r.usage.cacheReadTokens + r.usage.cacheWriteTokens).padStart(7)}  ${r.progress?.message ?? ''}`);
  console.log(`\n[${new Date().toLocaleTimeString()}] live ${live.length} · approvals ${pendingApprovals(s).length} · tokens ${fmtTokens(s.ledger.totalTokens)}\n${lines.join('\n')}`);
  if (autoApprove) for (const a of pendingApprovals(s)) void core.command('approval.resolve', { approvalId: a.id, decision: 'allow' });
}, 2000);

const shutdown = async (): Promise<void> => {
  await core.stop('signal');
  process.exit(0);
};
process.on('SIGINT', () => void shutdown());
process.on('SIGTERM', () => void shutdown());
