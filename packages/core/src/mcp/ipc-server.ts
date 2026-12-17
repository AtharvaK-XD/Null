import { randomBytes, timingSafeEqual } from 'node:crypto';
import { chmodSync, existsSync, mkdirSync, unlinkSync } from 'node:fs';
import { createServer, type Server, type Socket } from 'node:net';
import { platform } from 'node:os';
import { join } from 'node:path';
import { LineSplitter } from '../util';

/**
 * Local IPC between null-mcp (spawned by a CLI) and the core (master prompt §13, §31.10).
 * Unix socket mode 0600 in a 0700 dir / per-user named pipe; per-run tokens compared in constant time.
 */
export type IpcHandler = (runId: string, method: string, params: Record<string, unknown>) => Promise<unknown>;

export class IpcServer {
  private server: Server | null = null;
  private tokens = new Map<string, Buffer>(); // runId -> token
  readonly path: string;

  constructor(dir: string, private readonly handler: IpcHandler) {
    if (platform() === 'win32') this.path = `\\\\.\\pipe\\null-core-${process.pid}-${randomBytes(4).toString('hex')}`;
    else {
      mkdirSync(dir, { recursive: true, mode: 0o700 });
      this.path = join(dir, `core-${process.pid}.sock`);
    }
  }

  async listen(): Promise<void> {
    if (platform() !== 'win32' && existsSync(this.path)) unlinkSync(this.path);
    this.server = createServer((sock) => this.onConn(sock));
    await new Promise<void>((resolve, reject) => {
      this.server?.once('error', reject);
      this.server?.listen(this.path, () => resolve());
    });
    if (platform() !== 'win32') chmodSync(this.path, 0o600);
  }

  issue(runId: string): string {
    const tok = randomBytes(32);
    this.tokens.set(runId, tok);
    return tok.toString('hex');
  }

  revoke(runId: string): void {
    this.tokens.delete(runId);
  }

  private check(runId: string, token: string): boolean {
    const expected = this.tokens.get(runId);
    if (!expected || !/^[a-f0-9]{64}$/.test(token)) return false;
    return timingSafeEqual(expected, Buffer.from(token, 'hex'));
  }

  private onConn(sock: Socket): void {
    const splitter = new LineSplitter((line) => {
      let msg: { id?: unknown; runId?: unknown; token?: unknown; method?: unknown; params?: unknown };
      try {
        msg = JSON.parse(line) as typeof msg;
      } catch {
        return sock.write(`${JSON.stringify({ id: null, error: 'bad json' })}\n`);
      }
      const id = msg.id ?? null;
      if (typeof msg.runId !== 'string' || typeof msg.token !== 'string' || !this.check(msg.runId, msg.token))
        return sock.write(`${JSON.stringify({ id, error: 'unauthorized' })}\n`);
      if (typeof msg.method !== 'string') return sock.write(`${JSON.stringify({ id, error: 'no method' })}\n`);
      const params = (typeof msg.params === 'object' && msg.params !== null ? msg.params : {}) as Record<string, unknown>;
      this.handler(msg.runId, msg.method, params).then(
        (result) => sock.write(`${JSON.stringify({ id, result })}\n`),
        (err: unknown) => sock.write(`${JSON.stringify({ id, error: err instanceof Error ? err.message : String(err) })}\n`),
      );
    }, 1024 * 1024);
    sock.on('data', (c) => splitter.push(c));
    sock.on('error', () => sock.destroy());
  }

  async close(): Promise<void> {
    await new Promise<void>((r) => (this.server ? this.server.close(() => r()) : r()));
    if (platform() !== 'win32' && existsSync(this.path)) unlinkSync(this.path);
  }
}
