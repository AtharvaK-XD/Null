import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { AgentDefinition } from '@null/protocol';
import { NullError } from '@null/protocol';
import { childEnv, spawnCli, stopGracefully } from '../process';
import { findBinary, hasFlag, runCapture } from '../probe-util';
import { emptyCapabilities, type Emit, type ProviderAdapter, type ProviderCapabilities, type RunHandle, type StartRunInput } from '../types';
import { buildClaudeArgs, expandTools, redactArgv } from './args';
import { ClaudeStreamParser } from './parser';

const AUTH_RE = /(not logged in|please run \/login|invalid api key|authentication|unauthori[sz]ed|login required|oauth)/i;

export class ClaudeCodeAdapter implements ProviderAdapter {
  readonly id = 'claude-code' as const;

  async probe(): Promise<ProviderCapabilities> {
    const bin = findBinary(['claude']);
    if (!bin) return emptyCapabilities(['`claude` not found on PATH. Install Claude Code, then run `claude` once to log in.']);
    const ver = await runCapture(bin, ['--version']);
    const help = await runCapture(bin, ['--help']);
    const h = help.out;
    const caps: ProviderCapabilities = {
      ...emptyCapabilities(),
      installed: true,
      binary: bin,
      version: ver.out.trim().split('\n')[0] ?? null,
      headless: hasFlag(h, '--print') || hasFlag(h, '-p,'),
      streaming: hasFlag(h, 'stream-json'),
      multiTurnStdin: hasFlag(h, '--input-format'),
      resume: hasFlag(h, '--resume'),
      nativeSubagents: hasFlag(h, '--agents'),
      mcp: hasFlag(h, '--mcp-config'),
      strictMcpConfig: hasFlag(h, '--strict-mcp-config'),
      permissionPromptTool: hasFlag(h, '--permission-prompt-tool'),
      hooks: hasFlag(h, '--settings'),
      reportsUsage: true,
      reportsCost: false,
      partialMessages: hasFlag(h, '--include-partial-messages'),
      appendSystemPrompt: hasFlag(h, '--append-system-prompt'),
      models: [
        { id: 'opus', contextWindow: 200_000 },
        { id: 'sonnet', contextWindow: 200_000 },
        { id: 'haiku', contextWindow: 200_000 },
      ],
      authState: 'unknown',
      notes: [
        'Runs on your Claude plan login. Null never reads credential files and stops any run that would bill an API key.',
      ],
      rawHelp: h,
    };
    if (!caps.headless) caps.notes.push('`--print` not detected in --help; headless runs may fail.');
    if (!caps.permissionPromptTool) caps.notes.push('No --permission-prompt-tool: approvals fall back to allow/deny lists only.');
    return caps;
  }

  async start(input: StartRunInput, emit: Emit): Promise<RunHandle> {
    const caps = input.capabilities;
    if (!caps.installed || !caps.binary) throw new NullError('CLI_NOT_FOUND', "Claude Code isn't installed or isn't on PATH.", { suggestedActions: ['Install Claude Code', 'Re-probe'] });
    mkdirSync(input.runDir, { recursive: true });

    let mcpConfigPath: string | null = null;
    if (input.mcp) {
      mcpConfigPath = join(input.runDir, 'mcp.json');
      const servers: Record<string, unknown> = {
        null: { type: 'stdio', command: input.mcp.command, args: input.mcp.args, env: input.mcp.env },
      };
      writeFileSync(mcpConfigPath, JSON.stringify({ mcpServers: servers }, null, 2), { mode: 0o600 });
    }

    const nativeAgents = nativeRoster(input.agent, input.roster);
    const args = buildClaudeArgs({
      agent: input.agent,
      model: input.model,
      systemAppend: input.prompt.system,
      mcpConfigPath,
      settingsPath: null,
      caps,
      nativeAgents,
      ...(input.resumeSessionId ? { resumeSessionId: input.resumeSessionId } : {}),
    });
    // Without stream-json stdin, the prompt goes as the positional argument.
    if (!caps.multiTurnStdin) args.push(input.prompt.user);

    // Plans only: if Claude Code says it is billing an API key instead of the user's Claude login,
    // stop before the first model call finishes and say how to fix it.
    let stop: (() => void) | null = null;
    const guarded: Emit = (ev) => {
      if (ev.kind === 'init' && ev.apiKeySource && ev.apiKeySource !== 'none') {
        const msg = `Stopped: Claude Code is using an API key (${ev.apiKeySource}) instead of your Claude plan. Remove ANTHROPIC_API_KEY or apiKeyHelper from your Claude settings, run \`claude\` once and sign in with /login.`;
        emit({ kind: 'stderr', line: msg });
        emit({ kind: 'parse_error', line: msg, error: 'auth' });
        stop?.();
        return;
      }
      emit(ev);
    };
    const parser = new ClaudeStreamParser(guarded);
    const proc = spawnCli({
      binary: caps.binary,
      args,
      cwd: input.cwd,
      env: childEnv({ ...input.env, MCP_TOOL_TIMEOUT: String((input.agent.limits.timeoutSec + 60) * 1000) }),
      onStdoutLine: (l) => parser.line(l),
      onStderrLine: (l) => {
        emit({ kind: 'stderr', line: l });
        if (AUTH_RE.test(l)) emit({ kind: 'parse_error', line: l, error: 'auth' });
      },
      keepStdinOpen: caps.multiTurnStdin,
    });
    stop = () => void proc.killTree();
    const send = (text: string): void =>
      proc.write(JSON.stringify({ type: 'user', message: { role: 'user', content: [{ type: 'text', text }] } }));
    if (caps.multiTurnStdin) send(input.prompt.user);

    input.signal.addEventListener('abort', () => void stopGracefully(proc), { once: true });

    const done = proc.exited.then(({ exitCode }) => ({ ok: exitCode === 0, subtype: exitCode === 0 ? 'exit' : 'crashed', text: null, exitCode }));
    return {
      pid: proc.pid,
      argvRedacted: [caps.binary, ...redactArgv(args)],
      sendUserMessage: async (text) => {
        if (!caps.multiTurnStdin) throw new NullError('INVALID_COMMAND', 'This Claude Code version does not accept follow-up messages on a live run.');
        send(text);
      },
      interrupt: async () => proc.signal('SIGINT'),
      kill: async () => {
        await stopGracefully(proc);
      },
      done,
    };
  }
}

/** Translate the agent's claude-code roster into `--agents` JSON. */
export function nativeRoster(agent: AgentDefinition, roster: AgentDefinition[]) {
  if (agent.subagents.mode === 'null') return {};
  const out: Record<string, { description: string; prompt: string; tools?: string[]; model?: string }> = {};
  for (const r of roster) {
    if (r.provider !== 'claude-code') continue;
    const tools = expandTools(r.tools.allow);
    out[r.slug] = { description: r.description, prompt: r.systemPrompt, ...(tools.length ? { tools } : {}), model: r.model };
  }
  return out;
}

export const isAuthError = (text: string): boolean => AUTH_RE.test(text);
