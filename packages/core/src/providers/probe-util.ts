import { execa } from 'execa';
import { existsSync } from 'node:fs';
import { homedir, platform } from 'node:os';
import { delimiter, join } from 'node:path';
import { resolveLaunch } from './process';

/** Locate a binary on PATH plus common install dirs (master prompt §14). */
export function findBinary(names: string[]): string | null {
  // Prefer a real executable (native installers) over an npm .cmd shim.
  const exts = platform() === 'win32' ? ['.exe', '.cmd', '.bat'] : [''];
  const dirs = [
    ...(process.env.PATH ?? '').split(delimiter),
    join(homedir(), '.local', 'bin'),
    join(homedir(), '.npm-global', 'bin'),
    join(homedir(), '.claude', 'local'),
    '/opt/homebrew/bin',
    '/usr/local/bin',
    join(process.env.APPDATA ?? '', 'npm'),
    join(process.env.LOCALAPPDATA ?? '', 'Programs', 'Antigravity'),
    '/Applications/Antigravity.app/Contents/Resources/app/bin',
  ].filter(Boolean);
  for (const d of dirs)
    for (const n of names)
      for (const e of exts) {
        const p = join(d, n + e);
        if (existsSync(p)) return p;
      }
  return null;
}

export async function runCapture(bin: string, args: string[], timeoutMs = 8000): Promise<{ ok: boolean; out: string }> {
  try {
    const launch = resolveLaunch(bin);
    const r = await execa(launch.file, [...launch.prefix, ...args], { timeout: timeoutMs, reject: false, all: true, env: { ...process.env, ...launch.env, NO_COLOR: '1' }, stdin: 'ignore' });
    return { ok: r.exitCode === 0, out: String(r.all ?? '') };
  } catch (e) {
    return { ok: false, out: e instanceof Error ? e.message : String(e) };
  }
}

export const hasFlag = (help: string, flag: string): boolean => help.includes(flag);
