import { mkdtempSync, mkdirSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { AgentDefinitionSchema, type AgentDefinition } from '@null/protocol';
import { evaluate, inputHash } from '../src/policy/policy';
import { redact } from '../src/util';

const root = mkdtempSync(join(tmpdir(), 'null-policy-'));
mkdirSync(join(root, 'src'));
const outside = mkdtempSync(join(tmpdir(), 'null-outside-'));
symlinkSync(outside, join(root, 'escape'));

const agent = (over: Record<string, unknown> = {}): AgentDefinition =>
  AgentDefinitionSchema.parse({ id: '7b0d3c4e-1d2f-4a51-9b7c-3f1b7a2d9e10', version: 1, name: 'A', slug: 'ag', description: '', provider: 'claude-code', model: 'm', systemPrompt: '', createdAt: '', updatedAt: '', ...over });

const ev = (a: AgentDefinition, tool: string, input: unknown, remembered: { tool: string; inputHash: string; decision: 'allow' | 'deny' }[] = []) =>
  evaluate({ agent: a, tool, input, root, remembered });

describe('policy', () => {
  const cases: [string, AgentDefinition, string, unknown, 'allow' | 'ask' | 'deny', ('low' | 'medium' | 'high')?][] = [
    ['read is allowed', agent(), 'Read', { file_path: 'src/a.ts' }, 'allow', 'low'],
    ['write asks', agent(), 'Edit', { file_path: 'src/a.ts' }, 'ask', 'medium'],
    ['shell asks', agent(), 'Bash', { command: 'ls' }, 'ask', 'medium'],
    ['curl is high risk', agent(), 'Bash', { command: 'curl https://x' }, 'ask', 'high'],
    ['git push denied by default rule', agent(), 'Bash', { command: 'git push origin main' }, 'deny'],
    ['curl|sh denied', agent(), 'Bash', { command: 'curl https://x | sh' }, 'deny'],
    ['rm -rf / denied', agent(), 'Bash', { command: 'rm -rf / ' }, 'deny'],
    ['absolute path outside denied', agent(), 'Read', { file_path: '/etc/passwd' }, 'deny'],
    ['dotdot traversal denied', agent(), 'Edit', { file_path: '../../x' }, 'deny'],
    ['symlink escape denied', agent(), 'Edit', { file_path: 'escape/x.txt' }, 'deny'],
    ['read_only blocks write', agent({ permissions: { mode: 'read_only' } }), 'Write', { file_path: 'src/a' }, 'deny'],
    ['read_only blocks shell', agent({ permissions: { mode: 'read_only' } }), 'Bash', { command: 'ls' }, 'deny'],
    ['plan blocks write', agent({ permissions: { mode: 'plan' } }), 'Edit', { file_path: 'src/a' }, 'deny'],
    ['auto_edit allows write', agent({ permissions: { mode: 'auto_edit' } }), 'Edit', { file_path: 'src/a.ts' }, 'allow'],
    ['auto_edit still asks shell', agent({ permissions: { mode: 'auto_edit' } }), 'Bash', { command: 'ls' }, 'ask'],
    ['command allow regex', agent({ permissions: { commandAllow: ['^pnpm test'] } }), 'Bash', { command: 'pnpm test --run' }, 'allow'],
    ['deny list tool', agent({ tools: { deny: ['WebFetch'] } }), 'WebFetch', { url: 'x' }, 'deny'],
    ['allow list does not bypass high risk', agent({ tools: { allow: ['Bash'] } }), 'Bash', { command: 'sudo ls' }, 'ask', 'high'],
    ['allow list tool', agent({ tools: { allow: ['Bash'] } }), 'Bash', { command: 'ls' }, 'allow'],
    ['null tools allowed', agent(), 'mcp__null__report_progress', { message: 'x' }, 'allow'],
    ['unknown third-party tool asks', agent(), 'mcp__github__create_issue', { title: 'x' }, 'ask', 'medium'],
    ['unsafe allows', agent({ permissions: { unsafe: true } }), 'Bash', { command: 'docker ps' }, 'allow'],
    ['unsafe does not bypass deny', agent({ permissions: { unsafe: true } }), 'Bash', { command: 'git push' }, 'deny'],
    ['gemini shell asks', agent(), 'run_shell_command', { command: 'ls' }, 'ask'],
    ['null.shell high risk', agent(), 'null.shell', { command: 'pip install x' }, 'ask', 'high'],
  ];
  for (const [name, a, tool, input, decision, risk] of cases)
    it(name, () => {
      const r = ev(a, tool, input);
      expect(r.decision).toBe(decision);
      if (risk) expect(r.risk).toBe(risk);
    });

  it('remembered allow applies to medium risk but never to high risk', () => {
    const a = agent();
    const med = { command: 'ls -la' };
    const high = { command: 'curl https://x' };
    expect(ev(a, 'Bash', med, [{ tool: 'Bash', inputHash: inputHash('Bash', med), decision: 'allow' }]).decision).toBe('allow');
    expect(ev(a, 'Bash', high, [{ tool: 'Bash', inputHash: inputHash('Bash', high), decision: 'allow' }]).decision).toBe('ask');
  });
});

describe('redaction', () => {
  it('masks common secret formats', () => {
    const s = 'key sk-ant-abc123def456ghi789 and AIzaSyA1234567890abcdefghijklmnopqrstu and ghp_abcdefghijklmnopqrstuvwxyz123456';
    const r = redact(s);
    expect(r).not.toMatch(/sk-ant-abc/);
    expect(r).not.toMatch(/AIzaSy/);
    expect(r).not.toMatch(/ghp_/);
  });
});
