import { describe, expect, it } from 'vitest';
import { childEnv, resolveLaunch } from '../src/providers/process';

describe('child processes', () => {
  it('never passes API billing variables to a CLI', () => {
    const env = childEnv({ ANTHROPIC_API_KEY: 'sk-x', GEMINI_API_KEY: 'g', FOO: '1' });
    expect(env.ANTHROPIC_API_KEY).toBeUndefined();
    expect(env.GEMINI_API_KEY).toBeUndefined();
    expect(env.FOO).toBe('1');
  });

  it('launches non-shim binaries as they are', () => {
    expect(resolveLaunch('/usr/local/bin/claude')).toEqual({ file: '/usr/local/bin/claude', prefix: [], env: {} });
  });
});

describe('Windows npm shims', () => {
  it('unwraps claude.cmd to node + cli.js so multi-line arguments never touch cmd.exe', async () => {
    const { mkdtempSync, writeFileSync } = await import('node:fs');
    const { tmpdir } = await import('node:os');
    const { join, resolve } = await import('node:path');
    const dir = mkdtempSync(join(tmpdir(), 'shim-'));
    const cmd = join(dir, 'claude.cmd');
    writeFileSync(cmd, '@ECHO off\r\n"%_prog%"  "%dp0%\\node_modules\\@anthropic-ai\\claude-code\\cli.js" %*\r\n');
    writeFileSync(join(dir, 'node.exe'), '');
    const real = process.platform;
    Object.defineProperty(process, 'platform', { value: 'win32' });
    try {
      const l = resolveLaunch(cmd);
      expect(l.file).toBe(join(dir, 'node.exe'));
      expect(l.prefix[0]).toBe(resolve(dir, 'node_modules\\@anthropic-ai\\claude-code\\cli.js'));
    } finally {
      Object.defineProperty(process, 'platform', { value: real });
    }
  });
});
