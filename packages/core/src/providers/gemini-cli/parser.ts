import type { Usage } from '@null/protocol';
import type { AdapterEvent } from '../types';
import { parseResetAt } from '../claude-code/parser';

/**
 * Parser for `gemini -p ... --output-format stream-json` (and the single-object `json` format).
 * Field names are read defensively (verify against the installed version; master prompt §11.2).
 */
type J = Record<string, unknown>;
const isObj = (v: unknown): v is J => typeof v === 'object' && v !== null && !Array.isArray(v);
const str = (v: unknown): string | null => (typeof v === 'string' ? v : null);
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);

const RATE_RE = /(quota|rate.?limit|429|resource.?exhausted|too many requests)/i;

/** Sum per-model token stats into one Usage. Accepts both stream-json `stats` and json `stats.models`. */
export function parseGeminiStats(stats: unknown): Usage | null {
  if (!isObj(stats)) return null;
  const u: Usage = { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 };
  let found = false;
  const add = (t: J): void => {
    const input = num(t.input_tokens) ?? num(t.prompt) ?? num(t.input);
    const output = num(t.output_tokens) ?? num(t.candidates) ?? num(t.output);
    const cached = num(t.cached) ?? num(t.cached_tokens) ?? 0;
    const thoughts = num(t.thoughts) ?? num(t.thoughts_tokens) ?? 0;
    const tool = num(t.tool) ?? num(t.tool_tokens) ?? 0;
    if (input !== null || output !== null) found = true;
    // Gemini reports cached tokens inside prompt; split them out so totals aren't double counted.
    u.inputTokens += Math.max(0, (input ?? 0) - cached);
    u.cacheReadTokens += cached;
    u.outputTokens += output ?? 0;
    u.thinkingTokens = (u.thinkingTokens ?? 0) + thoughts;
    u.toolTokens = (u.toolTokens ?? 0) + tool;
  };
  if (isObj(stats.models)) {
    for (const m of Object.values(stats.models)) if (isObj(m)) add(isObj(m.tokens) ? m.tokens : m);
  } else add(stats);
  return found ? u : null;
}

export class GeminiStreamParser {
  private n = 0;
  private assistantBuffer = '';
  private messageId = 'g_msg_0';
  constructor(private readonly emit: (e: AdapterEvent) => void) {}

  line(line: string): void {
    let obj: unknown;
    try {
      obj = JSON.parse(line);
    } catch (err) {
      if (RATE_RE.test(line)) this.emit({ kind: 'rate_limit', resetAt: parseResetAt(line), message: line });
      else this.emit({ kind: 'parse_error', line, error: (err as Error).message });
      return;
    }
    if (!isObj(obj)) return this.emit({ kind: 'raw', line });
    const type = str(obj.type);
    switch (type) {
      case 'init':
        this.emit({ kind: 'init', sessionId: str(obj.session_id), model: str(obj.model), tools: [], mcpServers: [], permissionMode: null });
        return;
      case 'message': {
        const role = str(obj.role);
        const content = str(obj.content) ?? '';
        if (role === 'assistant') {
          if (obj.delta === true || this.assistantBuffer) {
            this.assistantBuffer += content;
            this.emit({ kind: 'text.delta', messageId: this.messageId, text: content, parentToolUseId: null });
          } else {
            this.emit({ kind: 'message.final', messageId: `g_msg_${++this.n}`, blocks: [{ type: 'text', text: content }], usage: null, parentToolUseId: null });
          }
        } else if (role === 'user') this.emit({ kind: 'user.message', text: content });
        return;
      }
      case 'tool_use': {
        this.finishMessage();
        this.emit({
          kind: 'tool.call',
          toolUseId: str(obj.tool_id) ?? `g_tool_${++this.n}`,
          name: str(obj.tool_name) ?? 'unknown',
          input: obj.parameters ?? obj.args ?? {},
          parentToolUseId: null,
        });
        return;
      }
      case 'tool_result':
        this.emit({
          kind: 'tool.result',
          toolUseId: str(obj.tool_id) ?? '?',
          isError: obj.status === 'error',
          content: obj.output ?? obj.error ?? '',
          parentToolUseId: null,
        });
        return;
      case 'error': {
        const msg = str(obj.message) ?? JSON.stringify(obj);
        if (RATE_RE.test(msg)) this.emit({ kind: 'rate_limit', resetAt: parseResetAt(msg), message: msg });
        else this.emit({ kind: 'stderr', line: msg });
        return;
      }
      case 'result': {
        this.finishMessage();
        const usage = parseGeminiStats(obj.stats);
        if (usage) this.emit({ kind: 'usage', usage, cumulative: true });
        const ok = str(obj.status) !== 'error';
        this.emit({
          kind: 'result',
          ok,
          subtype: str(obj.status) ?? 'success',
          numTurns: null,
          durationMs: isObj(obj.stats) ? num(obj.stats.duration_ms) : null,
          costUsd: null,
          usage,
          text: null,
        });
        return;
      }
      default: {
        // `--output-format json`: single object {response, stats, error}
        if ('response' in obj || 'stats' in obj) {
          const text = str(obj.response);
          if (text) this.emit({ kind: 'message.final', messageId: `g_msg_${++this.n}`, blocks: [{ type: 'text', text }], usage: null, parentToolUseId: null });
          const usage = parseGeminiStats(obj.stats);
          if (usage) this.emit({ kind: 'usage', usage, cumulative: true });
          const err = isObj(obj.error) ? str(obj.error.message) : null;
          if (err && RATE_RE.test(err)) this.emit({ kind: 'rate_limit', resetAt: parseResetAt(err), message: err });
          this.emit({ kind: 'result', ok: !err, subtype: err ? 'error' : 'success', numTurns: null, durationMs: null, costUsd: null, usage, text });
          return;
        }
        this.emit({ kind: 'raw', line });
      }
    }
  }

  private finishMessage(): void {
    if (!this.assistantBuffer) return;
    this.emit({ kind: 'message.final', messageId: this.messageId, blocks: [{ type: 'text', text: this.assistantBuffer }], usage: null, parentToolUseId: null });
    this.assistantBuffer = '';
    this.messageId = `g_msg_${++this.n}`;
  }
}
