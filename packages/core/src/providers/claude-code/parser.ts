import type { ContentBlock, Usage } from '@null/protocol';
import type { AdapterEvent } from '../types';

/**
 * Parser for `claude -p --output-format stream-json --verbose` NDJSON.
 * Shapes follow Claude Code's documented SDK message format; every field is read
 * defensively and unknown lines are surfaced as `raw` events (master prompt §11).
 */

type J = Record<string, unknown>;
const isObj = (v: unknown): v is J => typeof v === 'object' && v !== null && !Array.isArray(v);
const str = (v: unknown): string | null => (typeof v === 'string' ? v : null);
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);

/** Tool names Claude Code uses to launch native sub-agents (verify via probe). */
export const NATIVE_SUBAGENT_TOOLS = new Set(['Task', 'Agent']);

export function parseClaudeUsage(u: unknown): Usage | null {
  if (!isObj(u)) return null;
  return {
    inputTokens: num(u.input_tokens) ?? 0,
    outputTokens: num(u.output_tokens) ?? 0,
    cacheReadTokens: num(u.cache_read_input_tokens) ?? 0,
    cacheWriteTokens: num(u.cache_creation_input_tokens) ?? 0,
  };
}

const RATE_LIMIT_RE = /(rate.?limit|usage limit|limit reached|429|too many requests|overloaded)/i;

/** Best-effort reset time parsing: ISO timestamps, unix epochs, "resets 4pm", "in 2h 10m". */
export function parseResetAt(text: string, now = new Date()): string | null {
  const iso = text.match(/\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:?\d{2})?/);
  if (iso) {
    const d = new Date(iso[0]);
    if (!Number.isNaN(d.getTime())) return d.toISOString();
  }
  const epoch = text.match(/\|(\d{10})\b/) ?? text.match(/reset[^0-9]{0,20}(\d{10})\b/i);
  if (epoch?.[1]) return new Date(Number(epoch[1]) * 1000).toISOString();
  for (const rel of text.matchAll(/\bin\s+(?:(\d+)\s*h(?:ours?|rs?)?)?\s*(?:(\d+)\s*m(?:in(?:utes?|s)?)?)?/gi)) {
    if (!rel[1] && !rel[2]) continue;
    const ms = (Number(rel[1] ?? 0) * 60 + Number(rel[2] ?? 0)) * 60_000;
    return new Date(now.getTime() + ms).toISOString();
  }
  const clock = text.match(/resets?\s+(?:at\s+)?(\d{1,2})(?::(\d{2}))?\s*(am|pm)/i);
  if (clock?.[1] && clock[3]) {
    let h = Number(clock[1]) % 12;
    if (clock[3].toLowerCase() === 'pm') h += 12;
    const d = new Date(now);
    d.setHours(h, Number(clock[2] ?? 0), 0, 0);
    if (d.getTime() <= now.getTime()) d.setDate(d.getDate() + 1);
    return d.toISOString();
  }
  return null;
}

export class ClaudeStreamParser {
  private msgCounter = 0;
  constructor(private readonly emit: (e: AdapterEvent) => void) {}

  line(line: string): void {
    let obj: unknown;
    try {
      obj = JSON.parse(line);
    } catch (err) {
      // Non-JSON line: could be a plain-text rate-limit message.
      if (RATE_LIMIT_RE.test(line)) this.emit({ kind: 'rate_limit', resetAt: parseResetAt(line), message: line });
      else this.emit({ kind: 'parse_error', line, error: (err as Error).message });
      return;
    }
    if (!isObj(obj)) return this.emit({ kind: 'raw', line });
    const type = str(obj.type);
    const parent = str(obj.parent_tool_use_id);

    switch (type) {
      case 'system': {
        if (obj.subtype === 'init') {
          const mcp = Array.isArray(obj.mcp_servers)
            ? obj.mcp_servers.filter(isObj).map((m) => ({ name: str(m.name) ?? '?', status: str(m.status) ?? '?' }))
            : [];
          this.emit({
            kind: 'init',
            sessionId: str(obj.session_id),
            model: str(obj.model),
            tools: Array.isArray(obj.tools) ? obj.tools.filter((t): t is string => typeof t === 'string') : [],
            mcpServers: mcp,
            permissionMode: str(obj.permissionMode) ?? str(obj.permission_mode),
            apiKeySource: str(obj.apiKeySource) ?? str(obj.api_key_source),
          });
        } else this.emit({ kind: 'raw', line });
        return;
      }
      case 'assistant': {
        const msg = isObj(obj.message) ? obj.message : null;
        if (!msg) return this.emit({ kind: 'raw', line });
        const id = str(msg.id) ?? `msg_${++this.msgCounter}`;
        const blocks: ContentBlock[] = [];
        const content = Array.isArray(msg.content) ? msg.content : [];
        for (const b of content) {
          if (!isObj(b)) continue;
          if (b.type === 'text' && typeof b.text === 'string') blocks.push({ type: 'text', text: b.text });
          else if (b.type === 'thinking' && typeof b.thinking === 'string') blocks.push({ type: 'thinking', text: b.thinking });
          else if (b.type === 'tool_use') {
            const tid = str(b.id) ?? `tool_${++this.msgCounter}`;
            const name = str(b.name) ?? 'unknown';
            blocks.push({ type: 'tool_use', id: tid, name, input: b.input });
          }
        }
        // Claude Code may stream one assistant line per content block with the same message id;
        // usage on these lines is per API call, so final accounting comes from `result`.
        this.emit({ kind: 'message.final', messageId: id, blocks, usage: parseClaudeUsage(msg.usage), parentToolUseId: parent });
        for (const b of blocks) {
          if (b.type !== 'tool_use') continue;
          this.emit({ kind: 'tool.call', toolUseId: b.id, name: b.name, input: b.input, parentToolUseId: parent });
          if (NATIVE_SUBAGENT_TOOLS.has(b.name)) {
            const inp = isObj(b.input) ? b.input : {};
            this.emit({
              kind: 'subagent.native.start',
              toolUseId: b.id,
              subagentType: str(inp.subagent_type),
              description: str(inp.description) ?? str(inp.prompt)?.slice(0, 120) ?? null,
              parentToolUseId: parent,
            });
          }
        }
        return;
      }
      case 'user': {
        const msg = isObj(obj.message) ? obj.message : null;
        const content = msg && Array.isArray(msg.content) ? msg.content : [];
        let handled = false;
        for (const b of content) {
          if (!isObj(b) || b.type !== 'tool_result') continue;
          handled = true;
          const tid = str(b.tool_use_id) ?? '?';
          this.emit({ kind: 'tool.result', toolUseId: tid, isError: b.is_error === true, content: b.content, parentToolUseId: parent });
        }
        if (!handled) this.emit({ kind: 'raw', line });
        return;
      }
      case 'stream_event': {
        const ev = isObj(obj.event) ? obj.event : null;
        if (ev && ev.type === 'content_block_delta' && isObj(ev.delta)) {
          const mid = str(obj.uuid) ?? 'stream';
          const d = ev.delta;
          if (d.type === 'text_delta' && typeof d.text === 'string')
            this.emit({ kind: 'text.delta', messageId: str((obj as J).message_id) ?? mid, text: d.text, parentToolUseId: parent });
          else if (d.type === 'thinking_delta' && typeof d.thinking === 'string')
            this.emit({ kind: 'thinking.delta', messageId: mid, text: d.thinking, parentToolUseId: parent });
        }
        return;
      }
      case 'rate_limit_event': {
        // Claude Code reports the subscription window here: {status, resetsAt (unix seconds), rateLimitType}.
        const info = isObj(obj.rate_limit_info) ? obj.rate_limit_info : obj;
        const epoch = num(info.resetsAt) ?? num(info.resets_at);
        const resetsAt = epoch ? new Date(epoch * (epoch < 1e12 ? 1000 : 1)).toISOString() : null;
        const raw = str(info.status) ?? 'allowed';
        const status = raw === 'rejected' ? 'rejected' : raw.includes('warning') ? 'warning' : 'allowed';
        this.emit({ kind: 'plan_window', resetsAt, status, windowType: str(info.rateLimitType) ?? str(info.rate_limit_type) });
        if (status === 'rejected') this.emit({ kind: 'rate_limit', resetAt: resetsAt, message: 'Claude plan limit reached' });
        return;
      }
      case 'result': {
        const subtype = str(obj.subtype) ?? 'unknown';
        const text = str(obj.result);
        const isErr = obj.is_error === true || subtype !== 'success';
        if (isErr && text && RATE_LIMIT_RE.test(text)) this.emit({ kind: 'rate_limit', resetAt: parseResetAt(text), message: text });
        this.emit({
          kind: 'result',
          ok: !isErr,
          subtype,
          numTurns: num(obj.num_turns),
          durationMs: num(obj.duration_ms),
          costUsd: num(obj.total_cost_usd),
          usage: parseClaudeUsage(obj.usage),
          text,
        });
        return;
      }
      default:
        this.emit({ kind: 'raw', line });
    }
  }
}
