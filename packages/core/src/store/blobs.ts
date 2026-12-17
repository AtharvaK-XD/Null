import { createHash } from 'node:crypto';
import { gunzipSync, gzipSync } from 'node:zlib';
import type { DB } from './db';

/** Content-addressed blob store (sha256 of plaintext, gzip at rest). */
export class BlobStore {
  constructor(private readonly db: DB) {}

  put(content: string | Buffer): string {
    const buf = typeof content === 'string' ? Buffer.from(content, 'utf8') : content;
    const sha = createHash('sha256').update(buf).digest('hex');
    this.db
      .prepare('insert or ignore into blobs (sha256, size, data, created_at) values (?, ?, ?, ?)')
      .run(sha, buf.length, gzipSync(buf), new Date().toISOString());
    return sha;
  }

  get(sha: string): Buffer | null {
    const r = this.db.prepare('select data from blobs where sha256 = ?').get(sha) as { data: Buffer } | undefined;
    return r ? gunzipSync(r.data) : null;
  }

  getText(sha: string): string | null {
    return this.get(sha)?.toString('utf8') ?? null;
  }
}
