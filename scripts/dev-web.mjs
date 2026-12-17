#!/usr/bin/env node
/**
 * Browser dev loop: headless core (simulator) + WS bridge + Vite renderer.
 *   pnpm dev:web [--real] [--scenario full-house]
 * Prints a URL whose #fragment carries a one-time token (fragments are never sent to the server).
 */
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const args = process.argv.slice(2);
const real = args.includes('--real');
const sIdx = args.indexOf('--scenario');
const scenario = sIdx >= 0 ? args[sIdx + 1] : null;
const token = randomBytes(24).toString('base64url');
const dataDir = real ? undefined : join(tmpdir(), `null-dev-${process.pid}`);

const coreArgs = ['--import', 'tsx', 'packages/core/src/bin/null-core.ts', '--ws', '7700', '--quiet'];
if (!real) coreArgs.push('--sim', '--data-dir', dataDir);
if (scenario) coreArgs.push('--scenario', scenario, '--speed', '1.5');

const core = spawn(process.execPath, coreArgs, { stdio: 'inherit', env: { ...process.env, NULL_WS_TOKEN: token } });
const vite = spawn('pnpm', ['--filter', '@null/desktop', 'web'], { stdio: 'inherit' });
setTimeout(() => console.log(`\n  Null (web):  http://127.0.0.1:5199/?ws=7700#token=${token}\n`), 2500);

const stop = () => {
  core.kill('SIGTERM');
  vite.kill('SIGTERM');
  process.exit(0);
};
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
