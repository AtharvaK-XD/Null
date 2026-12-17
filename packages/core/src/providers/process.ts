import { execa, type ResultPromise } from 'execa';
import treeKill from 'tree-kill';
import { LineSplitter } from '../util';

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
  const child: ResultPromise = execa(opts.binary, opts.args, {
    cwd: opts.cwd,
    env: opts.env,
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

/** Minimal environment for child CLIs. */
export function childEnv(extra: Record<string, string> = {}): Record<string, string> {
  const keep = ['PATH', 'HOME', 'USERPROFILE', 'APPDATA', 'LOCALAPPDATA', 'LANG', 'LC_ALL', 'TMPDIR', 'TEMP', 'TMP', 'SYSTEMROOT', 'XDG_CONFIG_HOME', 'SHELL'];
  const env: Record<string, string> = { TERM: 'dumb', NO_COLOR: '1', FORCE_COLOR: '0' };
  for (const k of keep) {
    const v = process.env[k];
    if (v) env[k] = v;
  }
  return { ...env, ...extra };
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
