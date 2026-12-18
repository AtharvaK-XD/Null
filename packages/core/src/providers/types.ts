import type { AgentDefinition, ContentBlock, PromptPart, ProviderId, Usage } from '@null/protocol';

export interface ModelInfo {
  id: string;
  contextWindow: number | null;
}

export interface ProviderCapabilities {
  installed: boolean;
  version: string | null;
  binary: string | null;
  headless: boolean;
  streaming: boolean;
  multiTurnStdin: boolean;
  resume: boolean;
  nativeSubagents: boolean;
  mcp: boolean;
  /** Claude Code: --strict-mcp-config (ignore the user's own MCP servers). */
  strictMcpConfig?: boolean;
  permissionPromptTool: boolean;
  hooks: boolean;
  reportsUsage: boolean;
  reportsCost: boolean;
  partialMessages: boolean;
  appendSystemPrompt: boolean;
  models: ModelInfo[];
  authState: 'ok' | 'required' | 'unknown';
  notes: string[];
  rawHelp?: string;
}

export const emptyCapabilities = (notes: string[] = []): ProviderCapabilities => ({
  installed: false,
  version: null,
  binary: null,
  headless: false,
  streaming: false,
  multiTurnStdin: false,
  resume: false,
  nativeSubagents: false,
  mcp: false,
  permissionPromptTool: false,
  hooks: false,
  reportsUsage: false,
  reportsCost: false,
  partialMessages: false,
  appendSystemPrompt: false,
  models: [],
  authState: 'unknown',
  notes,
});

export interface AssembledPrompt {
  parts: PromptPart[];
  system: string;
  user: string;
}

export type ApprovalDecision = { behavior: 'allow'; updatedInput: unknown } | { behavior: 'deny'; message: string };

export interface DelegationResult {
  status: 'completed' | 'failed' | 'cancelled' | 'running';
  childRunId: string;
  summary: string | null;
  output: string | null;
  usageTokens: number;
  handle?: string;
}

/**
 * The same powers the Null MCP server exposes, offered in-process to adapters
 * that can call them directly (sim, API adapters). CLI adapters reach them via null-mcp.
 */
export interface NullBridge {
  approve(toolName: string, input: unknown, toolUseId?: string): Promise<ApprovalDecision>;
  delegate(args: { agent: string; task: string; context?: string }): Promise<DelegationResult>;
  reportProgress(args: { message: string; percent?: number; step?: string }): void;
  memoryPut(key: string, value: string): void;
  memoryGet(key: string): string | null;
}

export interface McpInjection {
  /** Absolute node binary + script path for null-mcp. */
  command: string;
  args: string[];
  env: Record<string, string>;
}

export interface StartRunInput {
  runId: string;
  agent: AgentDefinition;
  model: string;
  prompt: AssembledPrompt;
  cwd: string;
  mcp: McpInjection | null;
  env: Record<string, string>;
  capabilities: ProviderCapabilities;
  bridge: NullBridge;
  roster: AgentDefinition[];
  resumeSessionId?: string;
  signal: AbortSignal;
  runDir: string;
}

export interface RunResult {
  ok: boolean;
  subtype: string;
  text: string | null;
  exitCode: number | null;
}

export interface RunHandle {
  pid: number | null;
  argvRedacted: string[];
  sendUserMessage(text: string): Promise<void>;
  interrupt(): Promise<void>;
  kill(reason: string): Promise<void>;
  done: Promise<RunResult>;
}

export type AdapterEvent =
  | {
      kind: 'init';
      sessionId: string | null;
      model: string | null;
      tools: string[];
      mcpServers: { name: string; status: string }[];
      permissionMode: string | null;
      /** Claude Code: where its credentials come from. 'none' means the subscription login. */
      apiKeySource?: string | null;
    }
  | { kind: 'text.delta'; messageId: string; text: string; parentToolUseId: string | null }
  | { kind: 'thinking.delta'; messageId: string; text: string; parentToolUseId: string | null }
  | { kind: 'message.final'; messageId: string; blocks: ContentBlock[]; usage: Usage | null; parentToolUseId: string | null }
  | { kind: 'user.message'; text: string }
  | { kind: 'tool.call'; toolUseId: string; name: string; input: unknown; parentToolUseId: string | null }
  | { kind: 'tool.result'; toolUseId: string; isError: boolean; content: unknown; parentToolUseId: string | null }
  | { kind: 'subagent.native.start'; toolUseId: string; subagentType: string | null; description: string | null; parentToolUseId: string | null }
  | { kind: 'subagent.native.stop'; toolUseId: string }
  | { kind: 'usage'; usage: Usage; cumulative: boolean }
  | { kind: 'rate_limit'; resetAt: string | null; message: string }
  /** The CLI's own report of the plan window: when it resets and whether it is close to the limit. */
  | { kind: 'plan_window'; resetsAt: string | null; status: 'allowed' | 'warning' | 'rejected'; windowType: string | null }
  | { kind: 'stderr'; line: string }
  | { kind: 'raw'; line: string }
  | {
      kind: 'result';
      ok: boolean;
      subtype: string;
      numTurns: number | null;
      durationMs: number | null;
      costUsd: number | null;
      usage: Usage | null;
      text: string | null;
    }
  | { kind: 'parse_error'; line: string; error: string };

export type Emit = (e: AdapterEvent) => void;

export interface ProviderAdapter {
  id: ProviderId;
  probe(): Promise<ProviderCapabilities>;
  start(input: StartRunInput, emit: Emit): Promise<RunHandle>;
}
