import { execa, type ResultPromise } from 'execa';
import { existsSync, readFileSync } from 'node:fs';
import { delimiter, dirname, extname, join, resolve } from 'node:path';
import treeKill from 'tree-kill';
import { NullError } from '@null/protocol';
import { LineSplitter } from '../util';

/**
 * How to launch a CLI without a shell.
 *
 * On Windows, npm installs CLIs as `.cmd` shims, which can only run through cmd.exe. Node refuses
 * arguments with line breaks there (they would allow command injection), and Null passes multi-line
 * system prompts. So a shim is resolved to the script it wraps and run with node directly: no cmd.exe,
 * no quoting rules, any argument is safe.
 */
export function resolveLaunch(binary: string): { file: string; prefix: string[]; env: Record<string, string> } {
  const ext = extname(binary).toLowerCase();
  if (process.platform !== 'win32' || (ext !== '.cmd' && ext !== '.bat')) return { file: binary, prefix: [], env: {} };
  const dir = dirname(binary);
  let shim = '';
  try {
    shim = readFileSync(binary, 'utf8');
  } catch {
    /* handled below */
  }
  // npm cmd-shim forms: "%~dp0\node_modules\pkg\cli.js" and "%dp0%\node_modules\pkg\cli.js"
  const m = /"%~?dp0%?\\?([^"%]+?\.(?:js|mjs|cjs))"/i.exec(shim);
  const exe = /"%~?dp0%?\\?([^"%]+?\.exe)"/i.exec(shim);
  if (!m && exe) return { file: resolve(dir, exe[1]!), prefix: [], env: {} };
  if (!m) {
    throw new NullError('CLI_NOT_FOUND', `Can't launch ${binary} safely: it is a Windows batch file Null can't unwrap.`, {
      suggestedActions: ['Install the CLI with npm or its native installer', 'Re-probe'],
    });
  }
  const script = resolve(dir, m[1]!);
  const local = join(dir, 'node.exe');
  if (existsSync(local)) return { file: local, prefix: [script], env: {} };
  for (const d of (process.env.PATH ?? '').split(delimiter)) {
    const n = join(d, 'node.exe');
    if (d && existsSync(n)) return { file: n, prefix: [script], env: {} };
  }
  // No Node on PATH: Electron can act as Node.
  return { file: process.execPath, prefix: [script], env: { ELECTRON_RUN_AS_NODE: '1' } };
}

export interface SpawnedCli {
  pid: number | null;
  write(line: string): void;
  closeStdin(): void;
  signal(sig: NodeJS.Signals): void;
  killTree(): Promise<void>;
  exited: Promise<{ exitCode: number | null; signal: string | null }>;
}

/**
 * Spawn an official CLI binary (argv array, shell: false, minimal env; master prompt §31.7)
 * and stream its stdout as lines.
 */
export function spawnCli(opts: {
  binary: string;
  args: string[];
  cwd: string;
  env: Record<string, string>;
  onStdoutLine: (line: string) => void;
  onStderrLine: (line: string) => void;
  keepStdinOpen: boolean;
}): SpawnedCli {
  const launch = resolveLaunch(opts.binary);
  const child: ResultPromise = execa(launch.file, [...launch.prefix, ...opts.args], {
    cwd: opts.cwd,
    env: { ...opts.env, ...launch.env },
    extendEnv: false,
    shell: false,
    stdin: 'pipe',
    stdout: 'pipe',
    stderr: 'pipe',
    reject: false,
    buffer: false,
    windowsHide: true,
  });
  const out = new LineSplitter(opts.onStdoutLine);
  const err = new LineSplitter(opts.onStderrLine);
  child.stdout?.on('data', (c: Buffer) => out.push(c));
  child.stderr?.on('data', (c: Buffer) => err.push(c));
  if (!opts.keepStdinOpen) child.stdin?.end();

  const exited = child.then(
    (r) => {
      out.flush();
      err.flush();
      return { exitCode: r.exitCode ?? null, signal: r.signal ?? null };
    },
    (e: unknown) => {
      out.flush();
      err.flush();
      opts.onStderrLine(e instanceof Error ? e.message : String(e));
      return { exitCode: null, signal: null };
    },
  );

  return {
    pid: child.pid ?? null,
    write: (line) => {
      if (child.stdin && !child.stdin.destroyed) child.stdin.write(`${line}\n`);
    },
    closeStdin: () => child.stdin?.end(),
    signal: (sig) => {
      if (child.pid) child.kill(sig);
    },
    killTree: () =>
      new Promise((resolve) => {
        if (!child.pid) return resolve();
        treeKill(child.pid, 'SIGKILL', () => resolve());
      }),
    exited,
  };
}

/**
 * Variables that would switch a CLI from the user's subscription login to metered API billing.
 * Null runs on plans only, so these never reach a child process, whatever the caller passes.
 */
const BILLING_VARS = [
  'ANTHROPIC_API_KEY',
  'ANTHROPIC_AUTH_TOKEN',
  'ANTHROPIC_BASE_URL',
  'CLAUDE_CODE_USE_BEDROCK',
  'CLAUDE_CODE_USE_VERTEX',
  'GEMINI_API_KEY',
  'GOOGLE_API_KEY',
  'GOOGLE_GENAI_USE_VERTEXAI',
  'GOOGLE_APPLICATION_CREDENTIALS',
  'GOOGLE_CLOUD_PROJECT',
];

/** Minimal environment for child CLIs. */
export function childEnv(extra: Record<string, string> = {}): Record<string, string> {
  const keep = ['PATH', 'HOME', 'USERPROFILE', 'APPDATA', 'LOCALAPPDATA', 'LANG', 'LC_ALL', 'TMPDIR', 'TEMP', 'TMP', 'SYSTEMROOT', 'XDG_CONFIG_HOME', 'SHELL'];
  const env: Record<string, string> = { TERM: 'dumb', NO_COLOR: '1', FORCE_COLOR: '0' };
  for (const k of keep) {
    const v = process.env[k];
    if (v) env[k] = v;
  }
  const out: Record<string, string> = { ...env, ...extra };
  for (const k of BILLING_VARS) delete out[k];
  return out;
}

/** Graceful stop: SIGINT → SIGTERM after 5s → tree kill after 10s. */
export async function stopGracefully(p: SpawnedCli): Promise<void> {
  let done = false;
  void p.exited.then(() => {
    done = true;
  });
  p.signal('SIGINT');
  await Promise.race([p.exited, new Promise((r) => setTimeout(r, 5000))]);
  if (done) return;
  p.signal('SIGTERM');
  await Promise.race([p.exited, new Promise((r) => setTimeout(r, 5000))]);
  if (!done) await p.killTree();
}
