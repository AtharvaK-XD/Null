import type { AgentDefinition } from '@null/protocol';
import type { ProviderCapabilities } from '../types';

/** Map Null tool groups to Claude Code tool names. */
const GROUPS: Record<string, string[]> = {
  '@read': ['Read', 'Glob', 'Grep', 'LS'],
  '@write': ['Edit', 'MultiEdit', 'Write', 'NotebookEdit'],
  '@shell': ['Bash'],
  '@web': ['WebFetch', 'WebSearch'],
};

export const expandTools = (names: string[]): string[] => [...new Set(names.flatMap((n) => GROUPS[n] ?? [n]))];

export interface ClaudeArgsInput {
  agent: AgentDefinition;
  model: string;
  systemAppend: string;
  mcpConfigPath: string | null;
  settingsPath: string | null;
  caps: ProviderCapabilities;
  nativeAgents: Record<string, { description: string; prompt: string; tools?: string[]; model?: string }>;
  resumeSessionId?: string;
}

/** Build argv (never a shell string). Flags gated on probed capabilities (master prompt §11.1). */
export function buildClaudeArgs(i: ClaudeArgsInput): string[] {
  const a: string[] = ['-p', '--output-format', 'stream-json', '--verbose'];
  if (i.caps.multiTurnStdin) a.push('--input-format', 'stream-json');
  if (i.caps.partialMessages) a.push('--include-partial-messages');
  a.push('--model', i.model);
  if (i.systemAppend && i.caps.appendSystemPrompt) a.push('--append-system-prompt', i.systemAppend);
  if (i.mcpConfigPath && i.caps.mcp) a.push('--mcp-config', i.mcpConfigPath);
  // Load only Null's tool server: the user's own MCP servers add start-up time, tokens and an injection surface.
  if (i.mcpConfigPath && i.caps.mcp && i.caps.strictMcpConfig) a.push('--strict-mcp-config');
  if (i.mcpConfigPath && i.caps.permissionPromptTool && !i.agent.permissions.unsafe)
    a.push('--permission-prompt-tool', 'mcp__null__approve');
  const allow = expandTools(i.agent.tools.allow);
  // Null MCP tools are always allowed so the agent can talk to the orchestrator.
  allow.push(...i.agent.tools.nullTools.map((t) => `mcp__null__${t}`));
  if (allow.length) a.push('--allowedTools', allow.join(','));
  const deny = expandTools(i.agent.tools.deny);
  if (i.agent.permissions.mode === 'read_only') deny.push(...GROUPS['@write']!, ...GROUPS['@shell']!);
  if (deny.length) a.push('--disallowedTools', [...new Set(deny)].join(','));
  a.push('--max-turns', String(i.agent.limits.maxTurns));
  if (i.settingsPath) a.push('--settings', i.settingsPath);
  if (Object.keys(i.nativeAgents).length && i.caps.nativeSubagents) a.push('--agents', JSON.stringify(i.nativeAgents));
  if (i.resumeSessionId && i.caps.resume) a.push('--resume', i.resumeSessionId);
  if (i.agent.permissions.unsafe) a.push('--dangerously-skip-permissions');
  else if (i.agent.permissions.mode === 'auto_edit') a.push('--permission-mode', 'acceptEdits');
  else if (i.agent.permissions.mode === 'plan') a.push('--permission-mode', 'plan');
  return a;
}

/** Argv for display: long prompt/JSON values shortened. */
export const redactArgv = (argv: string[]): string[] =>
  argv.map((v, idx) => {
    const prev = argv[idx - 1];
    if (prev === '--append-system-prompt' || prev === '--agents') return `<${v.length} chars>`;
    return v;
  });
