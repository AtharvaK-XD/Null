import type { ProviderId, Usage } from '@null/protocol';
import type { DB } from '../store/db';
import { nowIso } from '../util';

/** Model registry + price table (master prompt §17.4, §17.6). Pricing ships empty. */
export class ModelRegistry {
  constructor(private readonly db: DB) {}

  seed(provider: ProviderId, models: { id: string; contextWindow: number | null }[]): void {
    const ins = this.db.prepare("insert or ignore into model_registry (provider, model_id, context_window, source) values (?, ?, ?, 'seed')");
    for (const m of models) ins.run(provider, m.id, m.contextWindow);
  }

  /** Called when a CLI reports a model id; unknown ids are added with no window. */
  observe(provider: ProviderId, modelId: string): number | null {
    this.db.prepare("insert or ignore into model_registry (provider, model_id, context_window, source) values (?, ?, null, 'observed')").run(provider, modelId);
    return this.contextWindow(provider, modelId);
  }

  contextWindow(provider: ProviderId, modelId: string): number | null {
    const exact = this.db.prepare('select context_window from model_registry where provider = ? and model_id = ?').get(provider, modelId) as
      | { context_window: number | null }
      | undefined;
    if (exact?.context_window) return exact.context_window;
    // Aliases like "sonnet" vs reported "claude-sonnet-…": match by family substring.
    const rows = this.db.prepare('select model_id, context_window from model_registry where provider = ? and context_window is not null').all(provider) as {
      model_id: string;
      context_window: number;
    }[];
    const hit = rows.find((r) => modelId.includes(r.model_id) || r.model_id.includes(modelId));
    return hit?.context_window ?? null;
  }

  list(): { provider: string; model_id: string; context_window: number | null; source: string; verified_at: string | null }[] {
    return this.db.prepare('select * from model_registry order by provider, model_id').all() as never;
  }

  setWindow(provider: ProviderId, modelId: string, window: number | null): void {
    this.db
      .prepare("insert into model_registry (provider, model_id, context_window, source, verified_at) values (?, ?, ?, 'user', ?) on conflict(provider, model_id) do update set context_window = excluded.context_window, source = 'user', verified_at = excluded.verified_at")
      .run(provider, modelId, window, nowIso());
  }

  setPrice(provider: ProviderId, modelId: string, p: { input: number; output: number; cacheRead?: number; cacheWrite?: number; note?: string }): void {
    this.db
      .prepare(
        `insert into pricing (provider, model_id, input_per_mtok, output_per_mtok, cache_read_per_mtok, cache_write_per_mtok, source_note, updated_at)
         values (?, ?, ?, ?, ?, ?, ?, ?) on conflict(provider, model_id) do update set input_per_mtok = excluded.input_per_mtok,
         output_per_mtok = excluded.output_per_mtok, cache_read_per_mtok = excluded.cache_read_per_mtok,
         cache_write_per_mtok = excluded.cache_write_per_mtok, source_note = excluded.source_note, updated_at = excluded.updated_at`,
      )
      .run(provider, modelId, p.input, p.output, p.cacheRead ?? null, p.cacheWrite ?? null, p.note ?? null, nowIso());
  }

  /** null when no price is configured — the UI then shows "—", never 0. */
  estimateCost(provider: ProviderId, modelId: string, u: Usage): number | null {
    const p = this.db.prepare('select * from pricing where provider = ? and model_id = ?').get(provider, modelId) as
      | { input_per_mtok: number | null; output_per_mtok: number | null; cache_read_per_mtok: number | null; cache_write_per_mtok: number | null }
      | undefined;
    if (!p || p.input_per_mtok === null || p.output_per_mtok === null) return null;
    return (
      (u.inputTokens * p.input_per_mtok +
        u.outputTokens * p.output_per_mtok +
        u.cacheReadTokens * (p.cache_read_per_mtok ?? p.input_per_mtok) +
        u.cacheWriteTokens * (p.cache_write_per_mtok ?? p.input_per_mtok)) /
      1_000_000
    );
  }
}
