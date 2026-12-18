import { describe, expect, it } from 'vitest';
import { ClaudeStreamParser, parseResetAt } from '../src/providers/claude-code/parser';
import { buildClaudeArgs, redactArgv } from '../src/providers/claude-code/args';
import { GeminiStreamParser, parseGeminiStats } from '../src/providers/gemini-cli/parser';
import { emptyCapabilities, type AdapterEvent } from '../src/providers/types';
import { AgentDefinitionSchema } from '@null/protocol';
import { LineSplitter } from '../src/util';

/**
 * SYNTHETIC fixtures written from Claude Code / Gemini CLI documented output shapes.
 * Replace/extend with scrubbed real transcripts captured by the smoke test (master prompt §14).
 */
const CLAUDE_FIXTURE = [
  { type: 'system', subtype: 'init', session_id: 'sess-1', model: 'claude-sonnet-x', tools: ['Read', 'Bash', 'Task'], mcp_servers: [{ name: 'null', status: 'connected' }], permissionMode: 'default' },
  { type: 'assistant', message: { id: 'msg_1', content: [{ type: 'text', text: 'Looking at the code.' }, { type: 'tool_use', id: 'tu_1', name: 'Read', input: { file_path: 'a.ts' } }], usage: { input_tokens: 100, output_tokens: 20, cache_read_input_tokens: 900, cache_creation_input_tokens: 50 } }, parent_tool_use_id: null },
  { type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 'tu_1', content: 'export const a = 1', is_error: false }] }, parent_tool_use_id: null },
  { type: 'assistant', message: { id: 'msg_2', content: [{ type: 'tool_use', id: 'tu_task', name: 'Task', input: { subagent_type: 'reviewer', description: 'review it', prompt: 'review' } }], usage: { input_tokens: 10, output_tokens: 5 } }, parent_tool_use_id: null },
  { type: 'assistant', message: { id: 'msg_sub', content: [{ type: 'text', text: 'sub says hi' }], usage: { input_tokens: 30, output_tokens: 3 } }, parent_tool_use_id: 'tu_task' },
  { type: 'stream_event', uuid: 'u1', event: { type: 'content_block_delta', delta: { type: 'text_delta', text: 'Hel' } }, parent_tool_use_id: null },
  { type: 'result', subtype: 'success', is_error: false, num_turns: 3, duration_ms: 4200, total_cost_usd: 0.0123, usage: { input_tokens: 140, output_tokens: 28, cache_read_input_tokens: 900, cache_creation_input_tokens: 50 }, result: 'All done.' },
].map((o) => JSON.stringify(o));

const collect = (feed: (emit: (e: AdapterEvent) => void) => void): AdapterEvent[] => {
  const out: AdapterEvent[] = [];
  feed((e) => out.push(e));
  return out;
};

describe('ClaudeStreamParser', () => {
  it('maps the documented stream-json shapes', () => {
    const evs = collect((emit) => {
      const p = new ClaudeStreamParser(emit);
      for (const l of CLAUDE_FIXTURE) p.line(l);
    });
    const kinds = evs.map((e) => e.kind);
    expect(kinds).toEqual(['init', 'message.final', 'tool.call', 'tool.result', 'message.final', 'tool.call', 'subagent.native.start', 'message.final', 'text.delta', 'result']);
    const init = evs[0];
    expect(init?.kind === 'init' && init.sessionId).toBe('sess-1');
    const m1 = evs[1];
    expect(m1?.kind === 'message.final' && m1.usage).toEqual({ inputTokens: 100, outputTokens: 20, cacheReadTokens: 900, cacheWriteTokens: 50 });
    const sub = evs[7];
    expect(sub?.kind === 'message.final' && sub.parentToolUseId).toBe('tu_task');
    const res = evs.at(-1);
    expect(res?.kind === 'result' && res.costUsd).toBe(0.0123);
  });
  it('surfaces unknown and malformed lines instead of dropping them', () => {
    const evs = collect((emit) => {
      const p = new ClaudeStreamParser(emit);
      p.line('{"type":"brand_new_event","x":1}');
      p.line('not json at all');
      p.line('Claude usage limit reached. Your limit will reset at 5pm');
    });
    expect(evs.map((e) => e.kind)).toEqual(['raw', 'parse_error', 'rate_limit']);
  });
  it('parses reset times', () => {
    const now = new Date('2026-12-17T10:00:00');
    expect(parseResetAt('resets at 2026-12-17T16:40:00Z', now)).toBe('2026-12-17T16:40:00.000Z');
    expect(parseResetAt('try again in 2h 10m', now)).toBe(new Date(now.getTime() + 130 * 60_000).toISOString());
    expect(new Date(parseResetAt('limit resets 5pm', now) as string).getHours()).toBe(17);
    expect(parseResetAt('no time here', now)).toBeNull();
  });
});

describe('Claude argv', () => {
  const agent = AgentDefinitionSchema.parse({ id: '7b0d3c4e-1d2f-4a51-9b7c-3f1b7a2d9e10', version: 1, name: 'B', slug: 'builder', description: '', provider: 'claude-code', model: 'sonnet', systemPrompt: 'x', createdAt: '', updatedAt: '', tools: { allow: ['@read'] } });
  const caps = { ...emptyCapabilities(), installed: true, headless: true, multiTurnStdin: true, mcp: true, permissionPromptTool: true, appendSystemPrompt: true, partialMessages: true };
  it('gates flags on capabilities and never skips permissions by default', () => {
    const a = buildClaudeArgs({ agent, model: 'sonnet', systemAppend: 'SYS', mcpConfigPath: '/x/mcp.json', settingsPath: null, caps, nativeAgents: {} });
    expect(a).toContain('--permission-prompt-tool');
    expect(a).toContain('--include-partial-messages');
    expect(a).not.toContain('--dangerously-skip-permissions');
    expect(a[a.indexOf('--allowedTools') + 1]).toContain('Read');
    const noCaps = buildClaudeArgs({ agent, model: 'sonnet', systemAppend: 'SYS', mcpConfigPath: '/x/mcp.json', settingsPath: null, caps: { ...caps, permissionPromptTool: false, partialMessages: false }, nativeAgents: {} });
    expect(noCaps).not.toContain('--permission-prompt-tool');
    expect(noCaps).not.toContain('--include-partial-messages');
    expect(redactArgv(a).join(' ')).not.toContain('SYS');
  });
});

describe('GeminiStreamParser', () => {
  it('maps stream-json and splits cached tokens out of prompt tokens', () => {
    const lines = [
      { type: 'init', session_id: 'g1', model: 'gemini-pro-x' },
      { type: 'message', role: 'assistant', content: 'Hi ', delta: true },
      { type: 'message', role: 'assistant', content: 'there', delta: true },
      { type: 'tool_use', tool_name: 'read_file', tool_id: 't1', parameters: { path: 'a' } },
      { type: 'tool_result', tool_id: 't1', status: 'success', output: 'x' },
      { type: 'result', status: 'success', stats: { models: { 'gemini-pro-x': { tokens: { prompt: 1000, candidates: 50, cached: 600, thoughts: 10 } } }, duration_ms: 900 } },
    ].map((o) => JSON.stringify(o));
    const evs = collect((emit) => {
      const p = new GeminiStreamParser(emit);
      for (const l of lines) p.line(l);
    });
    expect(evs.map((e) => e.kind)).toEqual(['init', 'text.delta', 'text.delta', 'message.final', 'tool.call', 'tool.result', 'usage', 'result']);
    const u = evs.find((e) => e.kind === 'usage');
    expect(u?.kind === 'usage' && u.usage).toMatchObject({ inputTokens: 400, cacheReadTokens: 600, outputTokens: 50 });
  });
  it('handles the single-object json format', () => {
    expect(parseGeminiStats({ models: { m: { tokens: { prompt: 10, candidates: 5 } } } })).toMatchObject({ inputTokens: 10, outputTokens: 5 });
    const evs = collect((emit) => new GeminiStreamParser(emit).line(JSON.stringify({ response: 'ok', stats: { models: { m: { tokens: { prompt: 3, candidates: 1 } } } } })));
    expect(evs.map((e) => e.kind)).toEqual(['message.final', 'usage', 'result']);
  });
});

describe('LineSplitter', () => {
  it('handles partial and CRLF lines', () => {
    const out: string[] = [];
    const s = new LineSplitter((l) => out.push(l));
    s.push('{"a":');
    s.push('1}\r\n{"b"');
    s.push(':2}\n\n');
    s.push('tail');
    s.flush();
    expect(out).toEqual(['{"a":1}', '{"b":2}', 'tail']);
  });
});

describe('plans only', () => {
  it('reads the 5-hour window reset from rate_limit_event', () => {
    const out: AdapterEvent[] = [];
    const p = new ClaudeStreamParser((e) => out.push(e));
    p.line(JSON.stringify({ type: 'rate_limit_event', rate_limit_info: { status: 'allowed', resetsAt: 1766000000, rateLimitType: 'five_hour' } }));
    expect(out[0]).toEqual({ kind: 'plan_window', resetsAt: new Date(1766000000 * 1000).toISOString(), status: 'allowed', windowType: 'five_hour' });
  });

  it('turns a rejected window into a rate limit', () => {
    const out: AdapterEvent[] = [];
    const p = new ClaudeStreamParser((e) => out.push(e));
    p.line(JSON.stringify({ type: 'rate_limit_event', rate_limit_info: { status: 'rejected', resetsAt: 1766000000 } }));
    expect(out.map((e) => e.kind)).toEqual(['plan_window', 'rate_limit']);
  });

  it('reports where Claude Code gets its credentials', () => {
    const out: AdapterEvent[] = [];
    const p = new ClaudeStreamParser((e) => out.push(e));
    p.line(JSON.stringify({ type: 'system', subtype: 'init', session_id: 's', model: 'sonnet', tools: [], apiKeySource: 'ANTHROPIC_API_KEY' }));
    expect(out[0]).toMatchObject({ kind: 'init', apiKeySource: 'ANTHROPIC_API_KEY' });
  });
});
