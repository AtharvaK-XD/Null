import type {
  AgentDefinition,
  ContentBlock,
  MissionPlan,
  NullErrorInfo,
  PromptPart,
  ProviderId,
  RunState,
  Usage,
} from '@null/protocol';

export const BAY_COUNT = 12;
export const TEXT_TAIL_LIMIT = 6_000;
export const TIMELINE_LIMIT = 400;

export type TimelineItem =
  | { kind: 'assistant'; ts: string; messageId: string; blocks: ContentBlock[] }
  | { kind: 'user'; ts: string; text: string }
  | { kind: 'tool.call'; ts: string; toolUseId: string; name: string; input: unknown }
  | { kind: 'tool.result'; ts: string; toolUseId: string; isError: boolean; preview: string; durationMs: number | null }
  | { kind: 'state'; ts: string; state: RunState; reason?: string | undefined }
  | { kind: 'progress'; ts: string; message: string; percent?: number | undefined }
  | { kind: 'approval'; ts: string; approvalId: string; tool: string; decision?: 'allow' | 'deny' | 'expired' }
  | { kind: 'usage'; ts: string; delta: Usage }
  | { kind: 'error'; ts: string; error: NullErrorInfo }
  | { kind: 'raw'; ts: string; line: string; note: 'raw' | 'parse_error' | 'stderr' };

export interface RunView {
  id: string;
  parentRunId: string | null;
  missionId: string | null;
  taskId: string | null;
  agentId: string;
  agentVersion: number;
  agentName: string;
  provider: ProviderId;
  modelRequested: string;
  modelReported: string | null;
  title: string;
  depth: number;
  kind: string;
  state: RunState;
  stateReason: string | null;
  queuedAt: string;
  startedAt: string | null;
  endedAt: string | null;
  lastEventAt: string;
  usage: Usage;
  costUsd: number | null;
  costBasis: 'reported' | 'estimated' | 'none';
  context: { used: number; window: number | null };
  tps: number;
  ttftMs: number | null;
  turns: number;
  toolCalls: number;
  toolErrors: number;
  progress: { message: string; percent?: number | undefined } | null;
  textTail: string;
  currentMessageId: string | null;
  timeline: TimelineItem[];
  init: {
    sessionId: string | null;
    tools: string[];
    mcpServers: { name: string; status: string }[];
    permissionMode: string | null;
    cliVersion: string | null;
    promptParts: PromptPart[];
    argv: string[];
    cwd: string | null;
  } | null;
  files: { path: string; added: number; removed: number }[];
  rateLimitedUntil: string | null;
  error: NullErrorInfo | null;
  children: string[];
  /** Dock bay for top-level runs (0..11), null for sub-agents or unassigned. */
  bay: number | null;
  /** Satellite index for sub-agents relative to parent. */
  satellite: number | null;
  final: string | null;
}

export interface ApprovalView {
  id: string;
  runId: string;
  tool: string;
  preview: string;
  risk: 'low' | 'medium' | 'high';
  reason: string;
  agentName: string;
  createdAt: string;
  expiresAt: string;
  state: 'pending' | 'allow' | 'deny' | 'expired';
}

export interface MissionView {
  id: string;
  goal: string;
  workspace: string;
  plannerSlug: string;
  state: 'planning' | 'awaiting_plan_approval' | 'running' | 'merging' | 'testing' | 'completed' | 'failed' | 'cancelled';
  plan: MissionPlan | null;
  tasks: Record<string, { state: string; runId: string | null }>;
  reviews: Record<string, { verdict: 'approve' | 'changes'; issues: number }>;
  report: string | null;
  createdAt: string;
  endedAt: string | null;
  tests: { passed: boolean; summary: string } | null;
}

export interface ProviderView {
  provider: ProviderId;
  installed: boolean;
  version: string | null;
  headless: boolean;
  authState: 'ok' | 'required' | 'unknown';
  capabilities: Record<string, boolean>;
  models: string[];
  notes: string[];
}

export interface QuotaView {
  provider: ProviderId;
  windowStart: string;
  windowEnd: string;
  tokensUsed: number;
  limit: number | null;
  estimated: boolean;
  rateLimitedUntil: string | null;
  remainingPct?: number | null;
  weekly?: { remainingPct: number; resetsAt: string } | null;
}

export interface LedgerTotals {
  byProvider: Partial<Record<ProviderId, Usage & { costUsd: number }>>;
  totalTokens: number;
  realTokens: number; // excludes sim
}

export interface NullState {
  seq: number;
  coreId: string | null;
  coreStartedAt: string | null;
  coreVersion: string | null;
  heartbeat: { uptimeSec: number; liveRuns: number; queued: number; cpuPct: number; rssMb: number; ts: string } | null;
  relay: { state: 'disabled' | 'connecting' | 'online' | 'offline'; detail?: string | undefined };
  providers: Partial<Record<ProviderId, ProviderView>>;
  agents: Record<string, AgentDefinition>;
  runs: Record<string, RunView>;
  runOrder: string[];
  approvals: Record<string, ApprovalView>;
  missions: Record<string, MissionView>;
  missionOrder: string[];
  quota: Partial<Record<ProviderId, QuotaView>>;
  ledger: LedgerTotals;
  devices: Record<string, { name: string; platform: string; online: boolean; revoked: boolean; caps: string[]; fingerprint: string; lastSeenAt: string | null }>;
  pairing: Record<string, { name: string; platform: string; sas: string; fingerprint: string; expiresAt: string }>;
  memory: Record<string, Record<string, string>>;
  station: { path: string | null; files: { path: string; added: number; removed: number }[] };
  ticker: { ts: string; text: string }[];
}
