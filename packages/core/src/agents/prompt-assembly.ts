import { approxTokens, type AgentDefinition, type PromptPart } from '@null/protocol';
import type { AssembledPrompt } from '../providers/types';

export const PREAMBLE_VERSION = 1;

const part = (tag: string, source: string, text: string, channel: 'system' | 'user'): PromptPart => ({
  tag,
  source,
  text,
  bytes: Buffer.byteLength(text, 'utf8'),
  approxTokens: approxTokens(text),
  channel,
});

export const PLAN_CONTRACT = `Respond with ONLY a JSON object of this shape (no markdown fences):
{"summary": string, "tasks": [{"id": "T1", "title": string, "agent": "<slug from the roster>", "instructions": string,
 "dependsOn": ["T0"...], "worktree": "new" | "readonly" | "inherit:Tn", "acceptance": [string, ...], "review": boolean}]}
Between 1 and 24 tasks. Ids are T1, T2, ... The dependency graph must be acyclic.`;

export const REVIEW_CONTRACT = `Respond with ONLY a JSON object (no markdown fences):
{"verdict": "approve" | "changes", "issues": [{"severity": "blocker" | "major" | "minor", "file": string, "line"?: number, "message": string}]}`;

export const JUDGE_CONTRACT = `Respond with ONLY a JSON object (no markdown fences):
{"winner": number | null, "rationale": string, "merged"?: string, "scores": [{"member": number, "correctness": number, "completeness": number, "clarity": number}]}`;

/**
 * Build the full prompt from tagged parts (master prompt §12.4). Every part is recorded
 * for the Prompt Inspector, exactly as sent.
 */
export function assemblePrompt(args: {
  runId: string;
  agent: AgentDefinition;
  roster: AgentDefinition[];
  task: string;
  context?: string;
  contract?: string;
  continuation?: string;
  cwd: string;
}): AssembledPrompt {
  const { agent } = args;
  const parts: PromptPart[] = [];
  parts.push(
    part(
      'null.preamble',
      `null v${PREAMBLE_VERSION}`,
      `You are running inside Null, an AI agent orchestrator. Run id: ${args.runId}. Working directory: ${args.cwd}.
Use the \`null\` MCP tools to report progress, store notes, ask the human, and delegate to sub-agents. Do not modify files outside your working directory.`,
      'system',
    ),
  );
  const p = agent.permissions;
  const policyLines = [
    `Permission mode: ${p.mode}.`,
    p.mode === 'read_only' ? 'You may only read; writes and shell are blocked.' : 'File writes and shell commands may require human approval; wait for it, do not work around it.',
    p.commandDeny.length ? `Blocked command patterns: ${p.commandDeny.map((d) => `/${d}/`).join(', ')}.` : '',
    `Limits: ${agent.limits.maxTurns} turns, ${Math.round(agent.limits.timeoutSec / 60)} min${agent.limits.maxTokens ? `, ${agent.limits.maxTokens} tokens` : ''}.`,
  ].filter(Boolean);
  parts.push(part('null.policy', 'agent.permissions', policyLines.join('\n'), 'system'));
  if (args.roster.length && agent.subagents.maxFanout > 0) {
    parts.push(
      part(
        'null.roster',
        'agent.subagents.roster',
        `Sub-agents you can delegate to with the \`delegate\` tool (agent = slug):\n${args.roster
          .map((r) => `- ${r.slug} (${r.provider}, ${r.model}): ${r.description}`)
          .join('\n')}\nMax ${agent.subagents.maxFanout} in parallel, depth ${agent.subagents.maxDepth}.`,
        'system',
      ),
    );
  }
  if (agent.systemPrompt.trim()) parts.push(part('agent.system', `agent ${agent.slug} v${agent.version}`, agent.systemPrompt, 'system'));
  if (args.contract) parts.push(part('output.contract', 'null', args.contract, 'system'));
  if (args.continuation) parts.push(part('continuation', 'null (synthetic)', args.continuation, 'user'));
  if (args.context) parts.push(part('task.context', 'mission', args.context, 'user'));
  parts.push(part('task.spec', 'user', args.task, 'user'));

  return {
    parts,
    system: parts.filter((x) => x.channel === 'system').map((x) => x.text).join('\n\n'),
    user: parts.filter((x) => x.channel === 'user').map((x) => x.text).join('\n\n'),
  };
}

/** Pull the first JSON object out of model text (tolerates fences and chatter). */
export function extractJson(text: string): unknown {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const src = fenced?.[1] ?? text;
  const start = src.indexOf('{');
  if (start < 0) throw new Error('no JSON object found');
  let depth = 0;
  let inStr = false;
  let esc = false;
  for (let i = start; i < src.length; i++) {
    const c = src[i];
    if (inStr) {
      if (esc) esc = false;
      else if (c === '\\') esc = true;
      else if (c === '"') inStr = false;
      continue;
    }
    if (c === '"') inStr = true;
    else if (c === '{') depth++;
    else if (c === '}') {
      depth--;
      if (depth === 0) return JSON.parse(src.slice(start, i + 1));
    }
  }
  throw new Error('unterminated JSON object');
}
