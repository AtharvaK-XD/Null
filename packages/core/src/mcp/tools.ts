import { execa } from 'execa';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { z } from 'zod';
import type { NullBridge } from '../providers/types';
import { isInside, resolveReal } from '../policy/policy';
import { truncate } from '../util';

/** Tool definitions shared by the null-mcp server and the core IPC handler (master prompt §13). */
export const MCP_TOOL_SCHEMAS = {
  approve: z.object({ tool_name: z.string(), input: z.unknown(), tool_use_id: z.string().optional() }),
  delegate: z.object({ agent: z.string(), task: z.string(), context: z.string().optional() }),
  report_progress: z.object({ message: z.string().max(200), percent: z.number().min(0).max(100).optional(), step: z.string().optional() }),
  memory_get: z.object({ key: z.string() }),
  memory_put: z.object({ key: z.string(), value: z.string().max(65_536) }),
  request_approval: z.object({ title: z.string(), detail: z.string(), risk: z.enum(['low', 'medium', 'high']).default('medium') }),
  shell: z.object({ command: z.string(), timeoutSec: z.number().int().min(1).max(1800).optional() }),
  write_file: z.object({ path: z.string(), content: z.string() }),
  edit_file: z.object({ path: z.string(), oldText: z.string(), newText: z.string() }),
} as const;

export type McpToolName = keyof typeof MCP_TOOL_SCHEMAS;

export const MCP_TOOL_DESCRIPTIONS: Record<McpToolName, string> = {
  approve: 'Internal: permission prompt routing for Claude Code. Do not call directly.',
  delegate: 'Delegate a sub-task to another Null agent by slug. Blocks until it finishes and returns its summary.',
  report_progress: 'Report a short progress message (and optional percent) to the human watching in Null.',
  memory_get: 'Read a shared note for this mission by key.',
  memory_put: 'Store a shared note for this mission (other agents can read it).',
  request_approval: 'Ask the human a yes/no question before doing something consequential.',
  shell: 'Run a shell command in your working directory. Requires policy check and possibly human approval.',
  write_file: 'Write a file inside your working directory. Requires policy check and possibly human approval.',
  edit_file: 'Replace exact text in a file inside your working directory. Requires approval.',
};

const text = (s: string) => ({ content: [{ type: 'text' as const, text: s }] });

/** Execute an MCP tool call for a run (runs inside the core). */
export async function executeTool(name: string, raw: unknown, bridge: NullBridge, cwd: string): Promise<{ content: { type: 'text'; text: string }[]; isError?: boolean }> {
  switch (name) {
    case 'approve': {
      const a = MCP_TOOL_SCHEMAS.approve.parse(raw);
      const d = await bridge.approve(a.tool_name, a.input, a.tool_use_id);
      return text(JSON.stringify(d));
    }
    case 'delegate': {
      const a = MCP_TOOL_SCHEMAS.delegate.parse(raw);
      const r = await bridge.delegate(a);
      return { ...text(JSON.stringify({ status: r.status, summary: r.summary, usageTokens: r.usageTokens })), ...(r.status === 'failed' ? { isError: true } : {}) };
    }
    case 'report_progress': {
      const a = MCP_TOOL_SCHEMAS.report_progress.parse(raw);
      bridge.reportProgress({ message: a.message, ...(a.percent !== undefined ? { percent: a.percent } : {}), ...(a.step ? { step: a.step } : {}) });
      return text('ok');
    }
    case 'memory_get': {
      const a = MCP_TOOL_SCHEMAS.memory_get.parse(raw);
      return text(bridge.memoryGet(a.key) ?? '(not set)');
    }
    case 'memory_put': {
      const a = MCP_TOOL_SCHEMAS.memory_put.parse(raw);
      bridge.memoryPut(a.key, a.value);
      return text('stored');
    }
    case 'request_approval': {
      const a = MCP_TOOL_SCHEMAS.request_approval.parse(raw);
      const d = await bridge.approve('null.request_approval', { title: a.title, detail: a.detail, risk: a.risk });
      return text(d.behavior === 'allow' ? 'approved' : `denied: ${d.message}`);
    }
    case 'shell': {
      const a = MCP_TOOL_SCHEMAS.shell.parse(raw);
      const d = await bridge.approve('null.shell', { command: a.command });
      if (d.behavior === 'deny') return { ...text(`Denied: ${d.message}`), isError: true };
      const cmd = (d.updatedInput as { command?: string } | undefined)?.command ?? a.command;
      const r = await execa(cmd, { shell: true, cwd, reject: false, all: true, timeout: (a.timeoutSec ?? 300) * 1000, env: { PATH: process.env.PATH ?? '', HOME: process.env.HOME ?? '', NO_COLOR: '1' }, extendEnv: false });
      return { ...text(`exit ${r.exitCode}\n${truncate(String(r.all ?? ''), 256_000)}`), ...(r.exitCode !== 0 ? { isError: true } : {}) };
    }
    case 'write_file': {
      const a = MCP_TOOL_SCHEMAS.write_file.parse(raw);
      if (!isInside(cwd, a.path)) return { ...text('Denied: path outside working directory'), isError: true };
      const d = await bridge.approve('null.write_file', { path: a.path, bytes: a.content.length, content: truncate(a.content, 4000) });
      if (d.behavior === 'deny') return { ...text(`Denied: ${d.message}`), isError: true };
      const p = resolveReal(cwd, a.path);
      mkdirSync(dirname(p), { recursive: true });
      writeFileSync(p, a.content);
      return text(`wrote ${a.content.length} bytes`);
    }
    case 'edit_file': {
      const a = MCP_TOOL_SCHEMAS.edit_file.parse(raw);
      if (!isInside(cwd, a.path)) return { ...text('Denied: path outside working directory'), isError: true };
      const p = resolveReal(cwd, a.path);
      const cur = readFileSync(p, 'utf8');
      const count = cur.split(a.oldText).length - 1;
      if (count !== 1) return { ...text(`oldText must match exactly once (found ${count})`), isError: true };
      const d = await bridge.approve('null.edit_file', { path: a.path, oldText: truncate(a.oldText, 2000), newText: truncate(a.newText, 2000) });
      if (d.behavior === 'deny') return { ...text(`Denied: ${d.message}`), isError: true };
      writeFileSync(p, cur.replace(a.oldText, a.newText));
      return text('edited 1 location');
    }
    default:
      return { ...text(`unknown tool ${name}`), isError: true };
  }
}
