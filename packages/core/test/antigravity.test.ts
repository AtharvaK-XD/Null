import { chmodSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { AntigravityAdapter, agyModeArgs, parseAgyModels, parseAgyUsage } from '../src/providers/antigravity/adapter';
import { migrateGeminiModel } from '../src/agents/definitions';
import { builtInTemplates } from '../src/agents/templates';
import type { AdapterEvent } from '../src/providers/types';

const USAGE = `Quota:
Gemini Models  Weekly Limit Remaining     95%   2026-12-22 11:13 IST
Gemini Models  Five Hour Limit Remaining  100%  2026-12-18 19:27 IST
`;

describe('antigravity (agy)', () => {
  it('reads the 5-hour and weekly limits from agy usage as local time', () => {
    const u = parseAgyUsage(USAGE)!;
    expect(u.fiveHour?.remainingPct).toBe(100);
    expect(u.weekly?.remainingPct).toBe(95);
    expect(new Date(u.fiveHour!.resetsAt).getTime()).toBe(new Date(2026, 11, 18, 19, 27).getTime());
    expect(new Date(u.weekly!.resetsAt).getTime()).toBe(new Date(2026, 11, 22, 11, 13).getTime());
    expect(parseAgyUsage('Quota:\n')).toBeNull();
  });

  it('keeps the tightest window when several model groups are listed', () => {
    const u = parseAgyUsage(`${USAGE}Other Models  Five Hour Limit Remaining  40%  2026-12-18 18:00 IST\n`)!;
    expect(u.fiveHour?.remainingPct).toBe(40);
  });

  it('lists models from agy models', () => {
    const m = parseAgyModels('gemini-4-hydrogen-high    Gemini 4 Hydrogen (High)\ngemini-4-hydrogen-low     Gemini 4 Hydrogen (Low)\n');
    expect(m.map((x) => x.id)).toEqual(['gemini-4-hydrogen-high', 'gemini-4-hydrogen-low']);
  });

  it('never lets agy write without a human unless the agent is set to', () => {
    expect(agyModeArgs('read_only', false)).toEqual(['--mode', 'plan']);
    expect(agyModeArgs('default', false)).toEqual(['--mode', 'plan']);
    expect(agyModeArgs('auto_edit', false)).toEqual(['--mode', 'accept-edits']);
    expect(agyModeArgs('read_only', true)).toEqual(['--dangerously-skip-permissions']);
  });

  it('moves Gemini CLI agents to Antigravity', () => {
    expect(migrateGeminiModel('gemini-2.5-pro')).toBe('gemini-4-hydrogen-high');
    expect(migrateGeminiModel('gemini-2.5-flash')).toBe('gemini-4-hydrogen-low');
    expect(migrateGeminiModel('gemini-4-hydrogen-medium')).toBe('gemini-4-hydrogen-medium');
    const providers = new Set(builtInTemplates().map((t) => t.provider));
    expect(providers.has('gemini-cli')).toBe(false);
    expect(providers.has('antigravity')).toBe(true);
  });

  it.skipIf(process.platform === 'win32')('runs a prompt through agy and streams its answer, with no API keys', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'agy-'));
    const bin = join(dir, 'agy');
    // Fake agy: echoes its argv and whether any API key reached it.
    writeFileSync(
      bin,
      `#!/bin/sh
case "$1" in
  --version) echo "agy 1.0.0"; exit 0;;
  --help) echo "  --print  Run a single prompt"; echo "  --conversation  Resume"; exit 0;;
  models) echo "gemini-4-hydrogen-medium  Gemini 4 Hydrogen (Medium)"; exit 0;;
esac
echo "line one"
echo "key:\${GEMINI_API_KEY:-none}:\${GOOGLE_API_KEY:-none}"
for a in "$@"; do case "$a" in --mode|plan|--model|gemini-4-hydrogen-medium) echo "arg:$a";; esac; done
`,
    );
    chmodSync(bin, 0o755);
    const oldPath = process.env.PATH;
    process.env.PATH = `${dir}:${oldPath}`;
    process.env.GEMINI_API_KEY = 'should-not-pass';
    try {
      const a = new AntigravityAdapter();
      const caps = await a.probe();
      expect(caps.installed).toBe(true);
      expect(caps.headless).toBe(true);
      expect(caps.models.map((m) => m.id)).toEqual(['gemini-4-hydrogen-medium']);
      const events: AdapterEvent[] = [];
      const h = await a.start(
        {
          runId: 'r1234567890',
          agent: { ...builtInTemplates().find((t) => t.slug === 'scout')!, id: 'a1', version: 1 } as never,
          model: 'gemini-4-hydrogen-medium',
          prompt: { parts: [], system: 'You are Scout.\nRead only.', user: 'say hi' },
          cwd: dir,
          mcp: null,
          env: {},
          capabilities: caps,
          bridge: {} as never,
          roster: [],
          signal: new AbortController().signal,
          runDir: dir,
        },
        (e) => events.push(e),
      );
      const res = await h.done;
      expect(res.ok).toBe(true);
      expect(res.text).toContain('line one');
      expect(res.text).toContain('key:none:none');
      expect(res.text).toContain('arg:plan');
      expect(res.text).toContain('arg:gemini-4-hydrogen-medium');
      expect(events[0]?.kind).toBe('init');
      expect(events.some((e) => e.kind === 'text.delta')).toBe(true);
      expect(events.at(-1)?.kind).toBe('result');
      expect(h.argvRedacted.join(' ')).not.toContain('You are Scout');
    } finally {
      process.env.PATH = oldPath;
      delete process.env.GEMINI_API_KEY;
    }
  });
});
