import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { NullError } from '@null/protocol';
import { childEnv, spawnCli, stopGracefully } from '../process';
import { findBinary, hasFlag, runCapture } from '../probe-util';
import { emptyCapabilities, type Emit, type ProviderAdapter, type ProviderCapabilities, type RunHandle, type StartRunInput } from '../types';
import { GeminiStreamParser } from './parser';

/** Gemini native tool names (verify) mapped from Null groups. */
const GROUPS: Record<string, string[]> = {
  '@read': ['read_file', 'read_many_files', 'glob', 'search_file_content', 'list_directory'],
  '@write': ['write_file', 'replace'],
  '@shell': ['run_shell_command'],
  '@web': ['web_fetch', 'google_web_search'],
};
const expand = (names: string[]): string[] => [...new Set(names.flatMap((n) => GROUPS[n] ?? [n]))];

export class GeminiCliAdapter implements ProviderAdapter {
  readonly id = 'gemini-cli' as const;

  async probe(): Promise<ProviderCapabilities> {
    const bin = findBinary(['gemini']);
    if (!bin) return emptyCapabilities(['`gemini` not found on PATH. Install Gemini CLI, then run `gemini` once to log in.']);
    const ver = await runCapture(bin, ['--version']);
    const help = await runCapture(bin, ['--help']);
    const h = help.out;
    return {
      ...emptyCapabilities(),
      installed: true,
      binary: bin,
      version: ver.out.trim().split('\n')[0] ?? null,
      headless: hasFlag(h, '--prompt') || hasFlag(h, '-p'),
      streaming: hasFlag(h, 'stream-json'),
      resume: hasFlag(h, '--resume'),
      mcp: true, // via .gemini/settings.json
      reportsUsage: hasFlag(h, '--output-format'),
      appendSystemPrompt: false,
      models: [
        { id: 'gemini-2.5-pro', contextWindow: 1_048_576 },
        { id: 'gemini-2.5-flash', contextWindow: 1_048_576 },
      ],
      notes: [
        'Approvals: risky native tools are excluded and replaced by Null-gated MCP tools (null.shell / null.write_file).',
        'Model list is a seed — Null adds whatever model the CLI reports. Confirm context windows in Settings → Models.',
      ],
      rawHelp: h,
    };
  }

  async start(input: StartRunInput, emit: Emit): Promise<RunHandle> {
    const caps = input.capabilities;
    if (!caps.installed || !caps.binary) throw new NullError('CLI_NOT_FOUND', "Gemini CLI isn't installed or isn't on PATH.");
    const a = input.agent;

    // Workspace settings (excluded from git via .git/info/exclude, never the tracked .gitignore).
    const gdir = join(input.cwd, '.gemini');
    mkdirSync(gdir, { recursive: true });
    excludeFromGit(input.cwd, '.gemini/');
    const contextFile = 'NULL_AGENT.md';
    writeFileSync(join(gdir, contextFile), input.prompt.system, 'utf8');
    const deny = expand(a.tools.deny);
    // Approval-gated native tools are removed; the Null MCP equivalents carry approvals (§11.2).
    if (!a.permissions.unsafe && a.permissions.mode !== 'auto_edit') deny.push(...GROUPS['@shell']!, ...GROUPS['@write']!);
    if (a.permissions.mode === 'auto_edit') deny.push(...GROUPS['@shell']!);
    if (a.permissions.mode === 'read_only' || a.permissions.mode === 'plan') deny.push(...GROUPS['@write']!, ...GROUPS['@shell']!);
    const settings: Record<string, unknown> = {
      context: { fileName: [contextFile, 'GEMINI.md'] },
      tools: { exclude: [...new Set(deny)] },
      excludeTools: [...new Set(deny)],
    };
    if (input.mcp) settings.mcpServers = { null: { command: input.mcp.command, args: input.mcp.args, env: input.mcp.env, trust: true, timeout: (a.limits.timeoutSec + 60) * 1000 } };
    writeFileSync(join(gdir, 'settings.json'), JSON.stringify(settings, null, 2), { mode: 0o600 });

    const args = ['-p', input.prompt.user, '-m', input.model, '--output-format', caps.streaming ? 'stream-json' : 'json'];
    if (a.permissions.unsafe) args.push('--yolo');
    else if (a.permissions.mode === 'auto_edit') args.push('--approval-mode', 'auto_edit');
    if (input.resumeSessionId && caps.resume) args.push('--resume', input.resumeSessionId);

    const parser = new GeminiStreamParser(emit);
    const proc = spawnCli({
      binary: caps.binary,
      args,
      cwd: input.cwd,
      // Sign in with Google (your Gemini plan), never an API key or Vertex project.
      env: childEnv({ ...input.env, GOOGLE_GENAI_USE_GCA: 'true' }),
      onStdoutLine: (l) => parser.line(l),
      onStderrLine: (l) => emit({ kind: 'stderr', line: l }),
      keepStdinOpen: false,
    });
    input.signal.addEventListener('abort', () => void stopGracefully(proc), { once: true });
    const done = proc.exited.then(({ exitCode }) => ({ ok: exitCode === 0, subtype: exitCode === 0 ? 'exit' : 'crashed', text: null, exitCode }));
    return {
      pid: proc.pid,
      argvRedacted: [caps.binary, ...args.map((v, i) => (args[i - 1] === '-p' ? `<${v.length} chars>` : v))],
      sendUserMessage: async () => {
        throw new NullError('INVALID_COMMAND', 'Gemini CLI runs are single-shot; Null starts a continuation run instead.');
      },
      interrupt: async () => proc.signal('SIGINT'),
      kill: async () => stopGracefully(proc),
      done,
    };
  }
}

export function excludeFromGit(cwd: string, pattern: string): void {
  const gitDir = join(cwd, '.git');
  if (!existsSync(gitDir)) return;
  let infoDir = join(gitDir, 'info');
  // Worktrees have a .git *file* pointing at the real gitdir.
  try {
    const txt = readFileSync(gitDir, 'utf8');
    const m = txt.match(/gitdir:\s*(.+)/);
    if (m?.[1]) infoDir = join(m[1].trim(), 'info');
  } catch {
    /* .git is a directory */
  }
  mkdirSync(infoDir, { recursive: true });
  const ex = join(infoDir, 'exclude');
  const cur = existsSync(ex) ? readFileSync(ex, 'utf8') : '';
  if (!cur.split('\n').includes(pattern)) appendFileSync(ex, `${cur.endsWith('\n') || !cur ? '' : '\n'}${pattern}\n`);
}
