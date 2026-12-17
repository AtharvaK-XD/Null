import { randomUUID } from 'node:crypto';

export const uuid = (): string => randomUUID();
export const nowIso = (): string => new Date().toISOString();
export const sleep = (ms: number, signal?: AbortSignal): Promise<void> =>
  new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(signal.reason);
    const t = setTimeout(resolve, ms);
    signal?.addEventListener(
      'abort',
      () => {
        clearTimeout(t);
        reject(signal.reason);
      },
      { once: true },
    );
  });

/** Redact common secret formats (master prompt §31.9). */
const SECRET_PATTERNS: RegExp[] = [
  /sk-ant-[A-Za-z0-9_-]{10,}/g,
  /sk-[A-Za-z0-9_-]{20,}/g,
  /AIza[0-9A-Za-z_-]{30,}/g,
  /gh[pousr]_[A-Za-z0-9]{20,}/g,
  /xox[abprs]-[A-Za-z0-9-]{10,}/g,
  /eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/g,
  /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g,
];

export function redact(text: string): string {
  let out = text;
  for (const p of SECRET_PATTERNS) out = out.replace(p, '[REDACTED]');
  return out;
}

export const truncate = (s: string, n: number): string => (s.length <= n ? s : `${s.slice(0, n)}… [+${s.length - n} chars]`);

export const preview = (v: unknown, n = 2000): string => {
  const s = typeof v === 'string' ? v : JSON.stringify(v, null, 2) ?? String(v);
  return truncate(redact(s), n);
};

/** Line splitter for NDJSON streams that tolerates partial and huge lines. */
export class LineSplitter {
  private buf = '';
  constructor(private readonly onLine: (line: string) => void, private readonly maxLine = 8 * 1024 * 1024) {}
  push(chunk: string | Buffer): void {
    this.buf += typeof chunk === 'string' ? chunk : chunk.toString('utf8');
    let idx: number;
    while ((idx = this.buf.indexOf('\n')) >= 0) {
      const line = this.buf.slice(0, idx).replace(/\r$/, '');
      this.buf = this.buf.slice(idx + 1);
      if (line.trim()) this.onLine(line);
    }
    if (this.buf.length > this.maxLine) {
      this.onLine(this.buf);
      this.buf = '';
    }
  }
  flush(): void {
    if (this.buf.trim()) this.onLine(this.buf);
    this.buf = '';
  }
}
