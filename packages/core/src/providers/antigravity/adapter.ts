import { spawn } from 'node:child_process';
import { NullError } from '@null/protocol';
import { childEnv, spawnCli, stopGracefully } from '../process';
import { findBinary, hasFlag, runCapture } from '../probe-util';
import { emptyCapabilities, type Emit, type ModelInfo, type ProviderAdapter, type ProviderCapabilities, type RunHandle, type StartRunInput } from '../types';

/**
 * Antigravity CLI (`agy`), the successor to Gemini CLI. Runs on the Google AI Pro / Ultra
 * sign-in that `agy login` caches; Null never passes an API key.
 *
 * Verified against agy --help: -p/--print, --model, --mode (accept-edits|auto|plan),
 * --dangerously-skip-permissions, --print-timeout, --output-format (text|json|stream-json).
 * The stream-json event shape is not verified yet, so runs use text output: the answer
 * streams line by line, but per-run token counts are not available. Plan windows come
 * from `agy usage`, which reports the real 5-hour and weekly limits.
 */

const AUTH_RE = /(authentication required|not (signed|logged) in|please (sign|log) ?in|agy login|unauthenticated|invalid credentials)/i;
const LIMIT_RE = /(quota|rate.?limit|limit (reached|exceeded)|resource.?exhausted|too many requests|\b429\b)/i;

export interface AgyWindow {
  remainingPct: number;
  resetsAt: string;
}
export interface AgyUsage {
  fiveHour: AgyWindow | null;
  weekly: AgyWindow | null;
}

/**
 * Parse `agy usage`, e.g.
 *   Gemini Models  Weekly Limit Remaining     95%   2026-12-22 11:13 IST
 *   Gemini Models  Five Hour Limit Remaining  100%  2026-12-18 19:27 IST
 * Times are printed in this machine's local zone, so they are read as local time.
 * With several model groups, the tightest one wins.
 */
export function parseAgyUsage(text: string): AgyUsage | null {
  const out: AgyUsage = { fiveHour: null, weekly: null };
  const re = /(five[\s-]*hour|weekly)\s+limit\s+remaining\s+(\d{1,3})\s*%\s+(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})/gi;
  for (const m of text.matchAll(re)) {
    const key = /weekly/i.test(m[1]!) ? 'weekly' : 'fiveHour';
    const at = new Date(Number(m[3]), Number(m[4]) - 1, Number(m[5]), Number(m[6]), Number(m[7]));
    if (Number.isNaN(at.getTime())) continue;
    const w: AgyWindow = { remainingPct: Math.min(100, Number(m[2])), resetsAt: at.toISOString() };
    const cur = out[key];
    if (!cur || w.remainingPct < cur.remainingPct) out[key] = w;
  }
  return out.fiveHour || out.weekly ? out : null;
}

export async function readAgyUsage(binary: string): Promise<AgyUsage | null> {
  const r = await runCapture(binary, ['usage'], 15_000);
  return r.ok ? parseAgyUsage(r.out) : null;
}

/** `agy models` prints "<id>  <label>" per line. */
export function parseAgyModels(text: string): ModelInfo[] {
  const out: ModelInfo[] = [];
  for (const line of text.split(/\r?\n/)) {
    const m = /^\s*([a-z0-9][a-z0-9._-]+)\s{2,}\S/i.exec(line);
    if (m) out.push({ id: m[1]!, contextWindow: 1_048_576 });
  }
  return out;
}

/** Null permission mode → agy flags. Anything that could write without a human goes through plan mode. */
export function agyModeArgs(mode: string, unsafe: boolean): string[] {
  if (unsafe) return ['--dangerously-skip-permissions'];
  if (mode === 'auto_edit') return ['--mode', 'accept-edits'];
  return ['--mode', 'plan'];
}

export class AntigravityAdapter implements ProviderAdapter {
  readonly id = 'antigravity' as const;

  async probe(): Promise<ProviderCapabilities> {
    const bin = findBinary(['agy']);
    if (!bin) return emptyCapabilities(['Antigravity CLI not found. Install it from antigravity.google, then run `agy login` once with your Google AI Pro account.']);
    const [ver, help, models] = await Promise.all([runCapture(bin, ['--version']), runCapture(bin, ['--help']), runCapture(bin, ['models'], 15_000)]);
    const h = help.out;
    const listed = models.ok ? parseAgyModels(models.out) : [];
    return {
      ...emptyCapabilities(),
      installed: true,
      binary: bin,
      version: ver.out.trim().split('\n')[0] ?? null,
      headless: hasFlag(h, '--print'),
      streaming: false,
      resume: hasFlag(h, '--conversation'),
      reportsUsage: false,
      models: listed.length ? listed : [{ id: 'gemini-4-hydrogen-medium', contextWindow: 1_048_576 }],
      authState: models.ok ? 'ok' : AUTH_RE.test(models.out) ? 'required' : 'unknown',
      notes: [
        'Runs on your Google AI Pro sign-in (`agy login`). Null never passes an API key.',
        'Plan windows are read from `agy usage`. Per-run token counts are not shown yet.',
        'Approvals: agents without auto-edit run in plan mode, so agy cannot change files on its own.',
      ],
      rawHelp: h,
    };
  }

  async start(input: StartRunInput, emit: Emit): Promise<RunHandle> {
    const caps = input.capabilities;
    if (!caps.installed || !caps.binary) throw new NullError('CLI_NOT_FOUND', "Antigravity CLI isn't installed or isn't on PATH.", { suggestedActions: ['Install', 'Re-probe'] });
    const a = input.agent;
    // agy has no system-prompt flag: the agent's instructions lead the prompt.
    const prompt = input.prompt.system ? `${input.prompt.system}\n\n---\n\n${input.prompt.user}` : input.prompt.user;
    const args = ['-p', prompt, '--model', input.model, '--output-format', 'text', ...agyModeArgs(a.permissions.mode, a.permissions.unsafe)];
    if (input.resumeSessionId && caps.resume) args.push('--conversation', input.resumeSessionId);

    const messageId = `agy_${input.runId.slice(0, 8)}`;
    let text = '';
    emit({ kind: 'init', sessionId: null, model: input.model, tools: [], mcpServers: [], permissionMode: args.includes('plan') ? 'plan' : a.permissions.unsafe ? 'unsafe' : 'accept-edits' });

    const proc = spawnCli({
      binary: caps.binary,
      args,
      cwd: input.cwd,
      env: childEnv({ ...input.env }),
      onStdoutLine: (l) => {
        const chunk = `${text ? '\n' : ''}${l}`;
        text += chunk;
        emit({ kind: 'text.delta', messageId, text: chunk, parentToolUseId: null });
      },
      onStderrLine: (l) => {
        emit({ kind: 'stderr', line: l });
        if (AUTH_RE.test(l)) emit({ kind: 'parse_error', line: l, error: 'auth' });
        else if (LIMIT_RE.test(l)) emit({ kind: 'rate_limit', resetAt: null, message: l });
      },
      keepStdinOpen: false,
    });
    input.signal.addEventListener('abort', () => void stopGracefully(proc), { once: true });

    const done = proc.exited.then(({ exitCode }) => {
      const ok = exitCode === 0;
      if (text) emit({ kind: 'message.final', messageId, blocks: [{ type: 'text', text }], usage: null, parentToolUseId: null });
      emit({ kind: 'result', ok, subtype: ok ? 'success' : 'crashed', numTurns: 1, durationMs: null, costUsd: null, usage: null, text: text || null });
      return { ok, subtype: ok ? 'success' : 'crashed', text: text || null, exitCode };
    });
    return {
      pid: proc.pid,
      argvRedacted: [caps.binary, ...args.map((v, i) => (args[i - 1] === '-p' ? `<${v.length} chars>` : v))],
      sendUserMessage: async () => {
        throw new NullError('INVALID_COMMAND', 'Antigravity runs are single-shot for now; start a follow-up run instead.');
      },
      interrupt: async () => proc.signal('SIGINT'),
      kill: async () => stopGracefully(proc),
      done,
    };
  }

  /** Open a folder in the Antigravity IDE (station mode). */
  static async openFolder(binary: string, path: string): Promise<void> {
    const child = spawn(binary, [path], { detached: true, stdio: 'ignore', shell: false });
    child.unref();
  }
}
