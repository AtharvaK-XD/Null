import { spawn } from 'node:child_process';
import { NullError } from '@null/protocol';
import { findBinary, runCapture } from '../probe-util';
import { emptyCapabilities, type ProviderAdapter, type ProviderCapabilities, type RunHandle } from '../types';

/**
 * Antigravity (master prompt §4.1, §11.3). The probe looks for a non-interactive agent mode.
 * If none exists, Antigravity is an IDE station only: Null opens worktrees in it and watches files.
 */
const HEADLESS_HINTS = [/--print\b/, /\bexec\b.*agent/i, /--prompt\b/, /--headless\b/, /non-?interactive/i];

export class AntigravityAdapter implements ProviderAdapter {
  readonly id = 'antigravity' as const;

  async probe(): Promise<ProviderCapabilities> {
    const bin = findBinary(['antigravity', 'agy']);
    if (!bin) return emptyCapabilities(['Antigravity not found (looked for `antigravity` / `agy`).']);
    const ver = await runCapture(bin, ['--version']);
    const help = await runCapture(bin, ['--help']);
    const headless = HEADLESS_HINTS.some((r) => r.test(help.out));
    return {
      ...emptyCapabilities(),
      installed: true,
      binary: bin,
      version: ver.out.trim().split('\n')[0] ?? null,
      headless: false, // never auto-enabled: a detected hint is recorded for a human to verify
      notes: headless
        ? ['--help mentions a possible non-interactive mode. Verify it and implement a full adapter before enabling.']
        : ['No headless agent mode detected. Available as an IDE station: open worktrees, watch file changes. Token usage is not observable.'],
      rawHelp: help.out,
    };
  }

  async start(): Promise<RunHandle> {
    throw new NullError('PROVIDER_NOT_HEADLESS', "Antigravity has no headless agent mode on this version. Use it as an IDE station.", {
      suggestedActions: ['Open station'],
    });
  }

  /** Open a folder in the IDE (station mode). */
  static async openFolder(binary: string, path: string): Promise<void> {
    const child = spawn(binary, [path], { detached: true, stdio: 'ignore', shell: false });
    child.unref();
  }
}
