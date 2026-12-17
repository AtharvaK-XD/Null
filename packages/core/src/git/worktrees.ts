import { execa } from 'execa';
import { existsSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { NullError } from '@null/protocol';
import { excludeFromGit } from '../providers/gemini-cli/adapter';

/** Git worktree manager (master prompt §20). Only ever deletes `null/*` branches under `.null/`. */
export class Worktrees {
  constructor(private readonly repo: string) {}

  private async git(args: string[], cwd = this.repo): Promise<string> {
    const r = await execa('git', args, { cwd, reject: false, all: true });
    if (r.exitCode !== 0) throw new NullError('WORKTREE_ERROR', `git ${args[0]} failed`, { detail: String(r.all ?? '') });
    return String(r.stdout ?? '').trim();
  }

  async isRepo(): Promise<boolean> {
    const r = await execa('git', ['rev-parse', '--is-inside-work-tree'], { cwd: this.repo, reject: false });
    return r.exitCode === 0 && String(r.stdout).trim() === 'true';
  }

  async head(): Promise<string> {
    return this.git(['rev-parse', 'HEAD']);
  }

  /** Mission base branch, from current HEAD. */
  async missionBranch(missionId: string): Promise<{ branch: string; path: string }> {
    excludeFromGit(this.repo, '.null/');
    const branch = `null/mission/${missionId.slice(0, 8)}`;
    const path = join(this.repo, '.null', 'worktrees', missionId.slice(0, 8), '_mission');
    if (!existsSync(path)) {
      mkdirSync(join(path, '..'), { recursive: true });
      await this.git(['worktree', 'add', '-b', branch, path, 'HEAD']);
    }
    return { branch, path };
  }

  async taskWorktree(missionId: string, taskId: string, baseRef: string): Promise<{ branch: string; path: string }> {
    const branch = `null/${missionId.slice(0, 8)}/${taskId}`;
    const path = join(this.repo, '.null', 'worktrees', missionId.slice(0, 8), taskId);
    if (!existsSync(path)) {
      mkdirSync(join(path, '..'), { recursive: true });
      await this.git(['worktree', 'add', '-b', branch, path, baseRef]);
    }
    return { branch, path };
  }

  /** Commit everything the agent changed so it can be merged. Returns false when nothing changed. */
  async commitAll(path: string, message: string): Promise<boolean> {
    await this.git(['add', '-A'], path);
    const st = await execa('git', ['diff', '--cached', '--quiet'], { cwd: path, reject: false });
    if (st.exitCode === 0) return false;
    await this.git(['-c', 'user.name=Null', '-c', 'user.email=null@localhost', 'commit', '-m', message], path);
    return true;
  }

  async numstat(path: string, base: string): Promise<{ path: string; added: number; removed: number }[]> {
    const r = await execa('git', ['diff', '--numstat', base], { cwd: path, reject: false });
    return String(r.stdout ?? '')
      .split('\n')
      .filter(Boolean)
      .map((l) => {
        const [a, d, p] = l.split('\t');
        return { path: p ?? '?', added: Number(a) || 0, removed: Number(d) || 0 };
      });
  }

  async diff(path: string, base: string): Promise<string> {
    const r = await execa('git', ['diff', base], { cwd: path, reject: false });
    return String(r.stdout ?? '');
  }

  /** Merge a task branch into the mission worktree. Returns conflicting files (empty on success). */
  async merge(missionPath: string, branch: string): Promise<string[]> {
    const r = await execa('git', ['-c', 'user.name=Null', '-c', 'user.email=null@localhost', 'merge', '--no-ff', '--no-edit', branch], { cwd: missionPath, reject: false, all: true });
    if (r.exitCode === 0) return [];
    const c = await execa('git', ['diff', '--name-only', '--diff-filter=U'], { cwd: missionPath, reject: false });
    const files = String(c.stdout ?? '').split('\n').filter(Boolean);
    return files.length ? files : ['(merge failed)'];
  }

  async abortMerge(missionPath: string): Promise<void> {
    await execa('git', ['merge', '--abort'], { cwd: missionPath, reject: false });
  }

  async remove(path: string, branch: string): Promise<void> {
    if (!branch.startsWith('null/')) throw new NullError('WORKTREE_ERROR', 'refusing to delete a non-null branch');
    await execa('git', ['worktree', 'remove', '--force', path], { cwd: this.repo, reject: false });
    await execa('git', ['branch', '-D', branch], { cwd: this.repo, reject: false });
  }
}
