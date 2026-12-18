import { AgentDefinitionSchema, NullError, type AgentDefinition, type AgentDraft } from '@null/protocol';
import type { DB } from '../store/db';
import type { EventBus } from '../bus/event-bus';
import { nowIso, uuid } from '../util';

/** Versioned agent definitions (master prompt §12.2). */
export class AgentRegistry {
  constructor(
    private readonly db: DB,
    private readonly bus: EventBus,
  ) {}

  list(): AgentDefinition[] {
    const rows = this.db
      .prepare(
        'select v.definition from agents a join agent_versions v on v.agent_id = a.id and v.version = a.current_version where a.deleted_at is null order by a.slug',
      )
      .all() as { definition: string }[];
    return rows.map((r) => parseStored(r.definition));
  }

  get(id: string, version?: number): AgentDefinition | null {
    const row = (
      version
        ? this.db.prepare('select definition from agent_versions where agent_id = ? and version = ?').get(id, version)
        : this.db
            .prepare('select v.definition from agents a join agent_versions v on v.agent_id = a.id and v.version = a.current_version where a.id = ? and a.deleted_at is null')
            .get(id)
    ) as { definition: string } | undefined;
    return row ? parseStored(row.definition) : null;
  }

  bySlug(slug: string): AgentDefinition | null {
    const r = this.db.prepare('select id from agents where slug = ? and deleted_at is null').get(slug) as { id: string } | undefined;
    return r ? this.get(r.id) : null;
  }

  upsert(draft: AgentDraft, agentId?: string): AgentDefinition {
    const now = nowIso();
    const existing = agentId ? this.get(agentId) : null;
    if (agentId && !existing) throw new NullError('NOT_FOUND', `agent ${agentId} not found`);
    const clash = this.db.prepare('select id from agents where slug = ? and deleted_at is null').get(draft.slug) as { id: string } | undefined;
    if (clash && clash.id !== agentId) throw new NullError('INVALID_COMMAND', `slug "${draft.slug}" is already used`);
    const def = AgentDefinitionSchema.parse({
      ...draft,
      id: existing?.id ?? uuid(),
      version: (existing?.version ?? 0) + 1,
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
    });
    this.db.transaction(() => {
      this.db.prepare('insert into agent_versions (agent_id, version, definition, created_at) values (?, ?, ?, ?)').run(def.id, def.version, JSON.stringify(def), now);
      if (existing) this.db.prepare('update agents set current_version = ?, slug = ? where id = ?').run(def.version, def.slug, def.id);
      else this.db.prepare('insert into agents (id, current_version, slug) values (?, ?, ?)').run(def.id, def.version, def.slug);
    })();
    this.bus.emit(existing ? 'agent.updated' : 'agent.created', { definition: def });
    return def;
  }

  delete(id: string): void {
    const r = this.db.prepare('update agents set deleted_at = ?, slug = slug || ? where id = ? and deleted_at is null').run(nowIso(), `#deleted-${Date.now()}`, id);
    if (!r.changes) throw new NullError('NOT_FOUND', `agent ${id} not found`);
    this.bus.emit('agent.deleted', { agentId: id });
  }

  versions(id: string): AgentDefinition[] {
    return (this.db.prepare('select definition from agent_versions where agent_id = ? order by version desc').all(id) as { definition: string }[]).map((r) =>
      parseStored(r.definition),
    );
  }
}

/**
 * Older builds had API providers, and Google retired Gemini CLI for individual accounts.
 * Null runs on plans only, so those agents move to the CLI that replaced them.
 */
const MIGRATE: Record<string, string> = { 'anthropic-api': 'claude-code', 'gemini-api': 'antigravity', 'gemini-cli': 'antigravity' };
export function migrateGeminiModel(model: string): string {
  if (!/^gemini-[0-3]/i.test(model)) return model;
  return /flash|lite/i.test(model) ? 'gemini-4-hydrogen-low' : 'gemini-4-hydrogen-high';
}
function parseStored(json: string) {
  const raw = JSON.parse(json) as { provider?: string; model?: string };
  if (raw.provider && MIGRATE[raw.provider]) {
    raw.provider = MIGRATE[raw.provider];
    if (raw.provider === 'antigravity' && raw.model) raw.model = migrateGeminiModel(raw.model);
  }
  return AgentDefinitionSchema.parse(raw);
}
