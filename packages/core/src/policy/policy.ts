import { createHash } from 'node:crypto';
import { existsSync, realpathSync } from 'node:fs';
import { dirname, isAbsolute, relative, resolve } from 'node:path';
import type { AgentDefinition } from '@null/protocol';

export type Decision = 'allow' | 'ask' | 'deny';
export type Risk = 'low' | 'medium' | 'high';

export interface PolicyResult {
  decision: Decision;
  reason: string;
  risk: Risk;
}

export interface RememberedRule {
  tool: string;
  inputHash: string;
  decision: 'allow' | 'deny';
}

const READ_TOOLS = new Set(['Read', 'Glob', 'Grep', 'LS', 'read_file', 'read_many_files', 'glob', 'search_file_content', 'list_directory', 'WebFetch', 'WebSearch', 'web_fetch', 'google_web_search', 'TodoWrite', 'Task', 'Agent']);
const WRITE_TOOLS = new Set(['Edit', 'MultiEdit', 'Write', 'NotebookEdit', 'write_file', 'replace', 'mcp__null__write_file', 'mcp__null__edit_file', 'null.write_file', 'null.edit_file']);
const SHELL_TOOLS = new Set(['Bash', 'run_shell_command', 'mcp__null__shell', 'null.shell']);

export const HIGH_RISK_PATTERNS: RegExp[] = [
  /\bcurl\b/,
  /\bwget\b/,
  /\bssh\b/,
  /\bscp\b/,
  /\brm\s+-[a-z]*r/,
  /\bchmod\b/,
  /\bchown\b/,
  /\bsudo\b/,
  /\b(npm|pnpm|yarn|bun)\s+(i|install|add)\b/,
  /\bpip3?\s+install\b/,
  /\bgit\s+push\b/,
  /\bdocker\b/,
  /\bmkfs\b/,
  /\bdd\s+if=/,
];

export const normalizeInput = (input: unknown): string => {
  const v = typeof input === 'object' && input !== null ? (input as Record<string, unknown>) : { value: input };
  return JSON.stringify(v, Object.keys(v).sort());
};
export const inputHash = (tool: string, input: unknown): string => createHash('sha256').update(`${tool}\n${normalizeInput(input)}`).digest('hex');

const commandOf = (input: unknown): string | null => {
  if (typeof input !== 'object' || input === null) return null;
  const o = input as Record<string, unknown>;
  const c = o.command ?? o.cmd;
  return typeof c === 'string' ? c : null;
};

const pathsOf = (input: unknown): string[] => {
  if (typeof input !== 'object' || input === null) return [];
  const o = input as Record<string, unknown>;
  return ['file_path', 'path', 'notebook_path', 'absolute_path', 'filePath']
    .map((k) => o[k])
    .filter((v): v is string => typeof v === 'string');
};

/** Resolve a path following symlinks for the existing prefix (blocks symlink escapes). */
export function resolveReal(root: string, p: string): string {
  let abs = isAbsolute(p) ? p : resolve(root, p);
  let probe = abs;
  const tail: string[] = [];
  while (!existsSync(probe) && dirname(probe) !== probe) {
    tail.unshift(probe.slice(dirname(probe).length + 1));
    probe = dirname(probe);
  }
  try {
    abs = resolve(realpathSync(probe), ...tail);
  } catch {
    /* keep lexical */
  }
  return abs;
}

export const isInside = (root: string, p: string): boolean => {
  let realRoot = root;
  try {
    realRoot = realpathSync(root);
  } catch {
    /* lexical */
  }
  const rel = relative(realRoot, resolveReal(realRoot, p));
  return rel === '' || (!rel.startsWith('..') && !isAbsolute(rel));
};

export function classify(tool: string, input: unknown): { kind: 'read' | 'write' | 'shell' | 'other'; risk: Risk } {
  if (SHELL_TOOLS.has(tool)) {
    const cmd = commandOf(input) ?? '';
    return { kind: 'shell', risk: HIGH_RISK_PATTERNS.some((r) => r.test(cmd)) ? 'high' : 'medium' };
  }
  if (WRITE_TOOLS.has(tool)) return { kind: 'write', risk: 'medium' };
  if (READ_TOOLS.has(tool)) return { kind: 'read', risk: 'low' };
  if (tool.startsWith('mcp__null__')) return { kind: 'other', risk: 'low' };
  return { kind: 'other', risk: 'medium' };
}

/** Master prompt §19.1 — order matters. */
export function evaluate(args: {
  agent: AgentDefinition;
  tool: string;
  input: unknown;
  root: string;
  remembered: RememberedRule[];
  globalDeny?: string[];
}): PolicyResult {
  const { agent, tool, input, root } = args;
  const { kind, risk } = classify(tool, input);
  const cmd = commandOf(input);

  // 1. deny lists
  if (agent.tools.deny.includes(tool)) return { decision: 'deny', reason: `${tool} is on this agent's deny list`, risk };
  const denyRes = [...agent.permissions.commandDeny, ...(args.globalDeny ?? [])];
  if (cmd) for (const d of denyRes) if (safeRegex(d)?.test(cmd)) return { decision: 'deny', reason: `command matches deny rule /${d}/`, risk };

  // 2. path scope
  const scopeRoot = agent.permissions.pathScope === 'readonly' ? null : root;
  for (const p of pathsOf(input)) {
    if (!isInside(root, p)) return { decision: 'deny', reason: `path outside the working directory: ${p}`, risk: 'high' };
    if (kind === 'write' && !scopeRoot) return { decision: 'deny', reason: 'agent path scope is read-only', risk };
  }

  // 3. modes
  if (agent.permissions.mode === 'read_only' && (kind === 'write' || kind === 'shell')) return { decision: 'deny', reason: 'agent is read-only', risk };
  if (agent.permissions.mode === 'plan' && kind !== 'read' && kind !== 'other') return { decision: 'deny', reason: 'agent is in plan mode', risk };

  if (agent.permissions.unsafe) return { decision: 'allow', reason: 'agent marked UNSAFE (no approvals)', risk };

  // 4. allow lists (high-risk shell still needs an explicit command regex)
  if (kind === 'read') return { decision: 'allow', reason: 'read-only tool', risk };
  if (tool.startsWith('mcp__null__') && kind === 'other') return { decision: 'allow', reason: 'Null orchestration tool', risk };
  if (cmd) for (const a of agent.permissions.commandAllow) if (safeRegex(a)?.test(cmd)) return { decision: 'allow', reason: `command matches allow rule /${a}/`, risk };
  if (agent.tools.allow.includes(tool) && risk !== 'high') return { decision: 'allow', reason: `${tool} is on this agent's allow list`, risk };

  // 5. auto_edit
  if (agent.permissions.mode === 'auto_edit' && kind === 'write') return { decision: 'allow', reason: 'auto-edit mode (inside worktree)', risk };

  // 6. remembered decisions (never auto-allow high risk)
  const h = inputHash(tool, input);
  const rem = args.remembered.find((r) => r.tool === tool && r.inputHash === h);
  if (rem && !(rem.decision === 'allow' && risk === 'high')) return { decision: rem.decision, reason: 'remembered decision', risk };

  return { decision: 'ask', reason: kind === 'shell' ? 'shell commands need approval' : `${tool} needs approval`, risk };
}

function safeRegex(src: string): RegExp | null {
  try {
    return new RegExp(src);
  } catch {
    return null;
  }
}
