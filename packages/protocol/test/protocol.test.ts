import { describe, expect, it } from 'vitest';
import {
  AgentDefinitionSchema,
  canonicalJson,
  fmtTokens,
  ledIntensity,
  parseCommand,
  parseEvent,
  RUN_STATES,
  topoOrder,
  validatePlanGraph,
  type MissionPlan,
} from '../src';

const plan = (tasks: MissionPlan['tasks']): MissionPlan => ({ summary: 's', tasks });
const task = (id: string, dependsOn: string[] = [], agent = 'builder', worktree = 'new'): MissionPlan['tasks'][number] => ({
  id,
  title: id,
  agent,
  instructions: 'do',
  dependsOn,
  worktree,
  acceptance: ['ok'],
  review: true,
});

describe('plan graph validation', () => {
  const slugs = new Set(['builder', 'reviewer']);
  it('accepts a valid DAG and orders it', () => {
    const p = plan([task('T1'), task('T2', ['T1']), task('T3', ['T1', 'T2'], 'reviewer', 'inherit:T2')]);
    expect(validatePlanGraph(p, slugs)).toEqual([]);
    expect(topoOrder(p)).toEqual(['T1', 'T2', 'T3']);
  });
  it('detects cycles', () => {
    const issues = validatePlanGraph(plan([task('T1', ['T2']), task('T2', ['T1'])]), slugs);
    expect(issues.some((i) => i.message.includes('cycle'))).toBe(true);
  });
  it('detects unknown agents, deps and bad inherit', () => {
    const issues = validatePlanGraph(plan([task('T1', ['T9'], 'ghost', 'inherit:T5')]), slugs);
    const msgs = issues.map((i) => i.message).join('|');
    expect(msgs).toContain('unknown agent');
    expect(msgs).toContain('unknown dependency');
    expect(msgs).toContain('inherit target');
  });
});

describe('agent schema', () => {
  it('applies defaults', () => {
    const a = AgentDefinitionSchema.parse({
      id: '7b0d3c4e-1d2f-4a51-9b7c-3f1b7a2d9e10',
      version: 1,
      name: 'Builder',
      slug: 'builder',
      description: 'd',
      provider: 'claude-code',
      model: 'sonnet',
      systemPrompt: '',
      createdAt: 'x',
      updatedAt: 'x',
    });
    expect(a.permissions.mode).toBe('ask');
    expect(a.permissions.commandDeny.length).toBeGreaterThan(0);
    expect(a.limits.maxTurns).toBe(60);
  });
  it('rejects bad slugs', () => {
    expect(() =>
      AgentDefinitionSchema.parse({ id: 'x', version: 1, name: 'A', slug: 'Bad Slug', description: '', provider: 'sim', model: 'm', systemPrompt: '', createdAt: '', updatedAt: '' }),
    ).toThrow();
  });
});

describe('events', () => {
  it('parses a valid envelope and rejects a bad payload', () => {
    const base = { v: 1, seq: 1, coreId: 'c', ts: new Date().toISOString(), missionId: null, runId: 'r', parentRunId: null, blobRefs: [] };
    const e = parseEvent({ ...base, type: 'run.state', payload: { state: 'thinking' } });
    expect(e.type).toBe('run.state');
    expect(() => parseEvent({ ...base, type: 'run.state', payload: { state: 'flying' } })).toThrow();
    expect(() => parseEvent({ ...base, type: 'not.a.type', payload: {} })).toThrow();
  });
});

describe('commands', () => {
  it('validates payloads and canonicalises JSON', () => {
    const c = parseCommand({
      v: 1,
      id: '7b0d3c4e-1d2f-4a51-9b7c-3f1b7a2d9e10',
      deviceId: 'd',
      ts: 'now',
      type: 'run.cancel',
      payload: { runId: 'r1' },
      sig: 's',
    });
    expect(c.payload).toEqual({ runId: 'r1' });
    expect(canonicalJson({ b: 1, a: { d: 2, c: [1, { z: 1, y: 2 }] } })).toBe('{"a":{"c":[1,{"y":2,"z":1}],"d":2},"b":1}');
  });
});

describe('status patterns', () => {
  it('are bounded and deterministic for every state', () => {
    for (const s of RUN_STATES)
      for (let t = 0; t < 4; t += 0.13)
        for (let i = 0; i < 16; i++) {
          const v = ledIntensity(s, t, i, 16, 0.5);
          expect(v).toBeGreaterThanOrEqual(0);
          expect(v).toBeLessThanOrEqual(1);
          expect(ledIntensity(s, t, i, 16, 0.5)).toBe(v);
        }
  });
  it('formats tokens', () => {
    expect(fmtTokens(950)).toBe('950');
    expect(fmtTokens(12_400)).toBe('12.4k');
    expect(fmtTokens(1_240_000)).toBe('1.24M');
  });
});
