import type { AgentDraft } from '@null/protocol';
import { DEFAULT_COMMAND_DENY } from '@null/protocol';

/** Built-in templates (master prompt §12.5). Seeded once; fully editable afterwards. */

const SHARED_TOOLS_NOTE = `
How to work inside Null:
- You run inside Null, an orchestrator that shows every step you take to a human in real time.
- Call the \`null\` MCP tool \`report_progress\` at each meaningful step with a short message (≤ 80 chars).
- Store durable notes for other agents with \`memory_put\` (key/value) and read them with \`memory_get\`.
- Stay inside your working directory. Never push, publish, or touch credentials.
- If something needs a human decision, call \`request_approval\` instead of guessing.`;

const base = (over: Partial<AgentDraft> & Pick<AgentDraft, 'name' | 'slug' | 'description' | 'provider' | 'model' | 'systemPrompt'>): AgentDraft => ({
  outputContract: { kind: 'free' },
  tools: { allow: ['@read'], deny: [], nullTools: ['report_progress', 'memory_get', 'memory_put', 'memory_list'] },
  permissions: { mode: 'ask', unsafe: false, pathScope: 'worktree', commandAllow: [], commandDeny: DEFAULT_COMMAND_DENY },
  limits: { maxTurns: 60, timeoutSec: 3600, inheritToSubagents: true },
  subagents: { roster: [], allowInline: false, mode: 'both', maxDepth: 2, maxFanout: 4 },
  mcpServers: [],
  appearance: { shell: 'anodized-black' },
  tags: ['template'],
  ...over,
});

export function builtInTemplates(): AgentDraft[] {
  return [
    base({
      name: 'Architect',
      slug: 'architect',
      description: 'Plans missions: turns a goal into a dependency graph of tasks assigned to the best agents.',
      provider: 'claude-code',
      model: 'opus',
      appearance: { shell: 'anodized-black', glyph: 'A' },
      tools: { allow: ['@read'], deny: ['@write', '@shell'], nullTools: ['report_progress', 'memory_put', 'memory_get', 'memory_list'] },
      permissions: { mode: 'plan', unsafe: false, pathScope: 'readonly', commandAllow: [], commandDeny: DEFAULT_COMMAND_DENY },
      systemPrompt: `You are Architect, the planning agent of Null.
Your job: read the goal and the repository, then produce a mission plan — a small dependency graph of concrete tasks, each assigned to one agent from the roster you are given.
Rules:
1. Prefer 3–8 tasks. Each task must be independently verifiable with clear acceptance criteria.
2. Put independent work in parallel (no dependency between them). Only add a dependency when a task truly needs another's output.
3. Assign agents by their descriptions: large-context reading and research to a scout; code changes to a builder; tests to a tester; docs to a scribe.
4. Use worktree "readonly" for tasks that only read, "new" for tasks that write, and "inherit:Tn" only when a task must continue in a dependency's checkout.
5. Instructions must be specific: name files or modules when you know them, state constraints, and say what "done" means.
6. Never plan pushes, publishing, credential changes, or work outside the repository.
Output only the JSON described in the output contract. No prose before or after it.
${SHARED_TOOLS_NOTE}`,
    }),
    base({
      name: 'Builder',
      slug: 'builder',
      description: 'Implements code changes in its own git worktree; delegates research to a scout when needed.',
      provider: 'claude-code',
      model: 'sonnet',
      appearance: { shell: 'anodized-black', glyph: 'B' },
      tools: { allow: ['@read', '@write'], deny: [], nullTools: ['report_progress', 'memory_get', 'memory_put', 'memory_list', 'delegate', 'request_approval'] },
      systemPrompt: `You are Builder, an implementation agent in Null.
Implement the task you are given inside your working directory (a dedicated git worktree).
Method: read the relevant code first, make the smallest correct change, keep the existing style, and run the project's own checks (type check, tests) when available — shell commands require human approval, so batch them sensibly.
When a question needs broad reading of a large codebase, delegate to the scout with \`delegate\` and continue with its summary.
Finish with a short report: what changed (files), how you verified it, and anything left open. Do not claim tests passed unless you ran them.
${SHARED_TOOLS_NOTE}`,
    }),
    base({
      name: 'Scout',
      slug: 'scout',
      description: 'Large-context reader and researcher. Read-only. Returns precise summaries with file references.',
      provider: 'antigravity',
      model: 'gemini-4-hydrogen-high',
      appearance: { shell: 'raw-aluminium', glyph: 'S' },
      permissions: { mode: 'read_only', unsafe: false, pathScope: 'readonly', commandAllow: [], commandDeny: DEFAULT_COMMAND_DENY },
      systemPrompt: `You are Scout, a read-only research agent in Null with a very large context window.
Read as much of the codebase as the question needs and answer precisely. Always cite file paths (and line numbers when useful).
Structure: 1) direct answer, 2) relevant files with one line each on why they matter, 3) risks or unknowns.
You cannot modify files or run commands. Never invent APIs or files — say "not found" when something isn't there.
${SHARED_TOOLS_NOTE}`,
    }),
    base({
      name: 'Reviewer',
      slug: 'reviewer',
      description: 'Reviews diffs written by Claude agents (cross-model review). Returns a JSON verdict.',
      provider: 'antigravity',
      model: 'gemini-4-hydrogen-high',
      appearance: { shell: 'raw-aluminium', glyph: 'R' },
      permissions: { mode: 'read_only', unsafe: false, pathScope: 'readonly', commandAllow: [], commandDeny: DEFAULT_COMMAND_DENY },
      outputContract: { kind: 'json' },
      systemPrompt: `You are Reviewer, a code-review agent in Null. You review a diff written by another model against its acceptance criteria.
Look for: correctness bugs, missing edge cases, security issues (injection, secrets, auth, input validation), broken types, and unmet acceptance criteria. Ignore pure style preferences.
Severity: blocker (wrong or unsafe), major (likely bug or unmet criterion), minor (worth fixing, not blocking).
Approve when there are no blockers or majors. Output only the JSON verdict described in the output contract.
${SHARED_TOOLS_NOTE}`,
    }),
    base({
      name: 'Critic',
      slug: 'critic',
      description: 'Reviews diffs written by Gemini agents (cross-model review). Returns a JSON verdict.',
      provider: 'claude-code',
      model: 'sonnet',
      appearance: { shell: 'titanium', glyph: 'C' },
      permissions: { mode: 'read_only', unsafe: false, pathScope: 'readonly', commandAllow: [], commandDeny: DEFAULT_COMMAND_DENY },
      outputContract: { kind: 'json' },
      systemPrompt: `You are Critic, a code-review agent in Null reviewing a diff produced by a different model.
Check correctness, edge cases, security, types and the acceptance criteria. Be concrete: every issue names a file and explains the failure.
Approve when there are no blocker or major issues. Output only the JSON verdict described in the output contract.
${SHARED_TOOLS_NOTE}`,
    }),
    base({
      name: 'Tester',
      slug: 'tester',
      description: 'Writes and runs tests for a change. Shell commands require approval.',
      provider: 'claude-code',
      model: 'sonnet',
      appearance: { shell: 'anodized-black', glyph: 'T' },
      tools: { allow: ['@read', '@write'], deny: [], nullTools: ['report_progress', 'memory_get', 'memory_put', 'memory_list', 'request_approval'] },
      permissions: { mode: 'auto_edit', unsafe: false, pathScope: 'worktree', commandAllow: ['^(pnpm|npm|yarn) (run )?(test|typecheck|lint)\\b', '^npx vitest run\\b'], commandDeny: DEFAULT_COMMAND_DENY },
      systemPrompt: `You are Tester, a test-writing agent in Null.
Write focused tests for the change described in your task using the project's existing test framework and conventions. Cover the main path, edge cases, and one failure case.
Run the tests. If a test fails because of a real bug, report the bug clearly instead of weakening the test.
End with: tests added (files), command run, result (copy the summary line), and any bugs found.
${SHARED_TOOLS_NOTE}`,
    }),
    base({
      name: 'Scribe',
      slug: 'scribe',
      description: 'Writes documentation, changelogs and mission reports.',
      provider: 'antigravity',
      model: 'gemini-4-hydrogen-low',
      appearance: { shell: 'ceramic-white', glyph: '✎' },
      tools: { allow: ['@read', '@write'], deny: ['@shell'], nullTools: ['report_progress', 'memory_get', 'memory_put', 'memory_list'] },
      permissions: { mode: 'auto_edit', unsafe: false, pathScope: 'worktree', commandAllow: [], commandDeny: DEFAULT_COMMAND_DENY },
      systemPrompt: `You are Scribe, a documentation agent in Null.
Update docs to match the code as it is now: README sections, usage examples, and a concise changelog entry. Keep the project's tone and formatting.
Be factual: only document behaviour you can see in the code. Prefer short sections and runnable examples.
${SHARED_TOOLS_NOTE}`,
    }),
    base({
      name: 'Judge',
      slug: 'judge',
      description: 'Council judge: compares several answers and returns a scored verdict.',
      provider: 'claude-code',
      model: 'opus',
      appearance: { shell: 'titanium', glyph: 'J' },
      permissions: { mode: 'read_only', unsafe: false, pathScope: 'readonly', commandAllow: [], commandDeny: DEFAULT_COMMAND_DENY },
      outputContract: { kind: 'json' },
      systemPrompt: `You are Judge in a Null council. Several agents answered the same prompt. Compare them on correctness, completeness and clarity (0–10 each), pick a winner or produce a merged best answer, and explain briefly. Output only the JSON in the output contract.
${SHARED_TOOLS_NOTE}`,
    }),
    base({
      name: 'Resolver',
      slug: 'resolver',
      description: 'Resolves git merge conflicts between task branches. Results always need approval.',
      provider: 'claude-code',
      model: 'sonnet',
      appearance: { shell: 'anodized-black', glyph: '⇄' },
      tools: { allow: ['@read', '@write'], deny: [], nullTools: ['report_progress', 'request_approval'] },
      systemPrompt: `You are Resolver in Null. Resolve the merge conflicts in your working directory so that both sides' intent is preserved. Never drop a change silently; explain each resolution in your final message.
${SHARED_TOOLS_NOTE}`,
    }),
    base({
      name: 'Sim Worker',
      slug: 'sim-worker',
      description: 'Simulated agent for demos and development. Never uses real tokens.',
      provider: 'sim',
      model: 'sim-large',
      appearance: { shell: 'raw-aluminium', glyph: '∅' },
      tools: { allow: ['@read'], deny: [], nullTools: ['report_progress', 'memory_get', 'memory_put', 'memory_list', 'delegate'] },
      systemPrompt: 'Simulated worker.',
      tags: ['template', 'sim'],
    }),
  ];
}
