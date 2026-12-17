import Database from 'better-sqlite3';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

export type DB = Database.Database;

/**
 * Local store (master prompt §29). Plain SQL migrations on better-sqlite3;
 * see docs/DECISIONS.md for why drizzle was deferred.
 */
const MIGRATIONS: string[] = [
  `
  create table meta (key text primary key, value text not null);
  create table settings (key text primary key, value text not null, updated_at text not null);
  create table workspaces (
    id text primary key, name text not null, path text not null unique, default_branch text,
    test_command text, install_command text, created_at text not null
  );
  create table agents (id text primary key, current_version integer not null, slug text not null unique, deleted_at text);
  create table agent_versions (
    agent_id text not null, version integer not null, definition text not null, created_at text not null,
    primary key (agent_id, version)
  );
  create table events (
    seq integer primary key, ts text not null, type text not null, mission_id text, run_id text,
    parent_run_id text, payload text not null, blob_refs text not null default '[]'
  );
  create index events_run on events(run_id);
  create table snapshots (seq integer primary key, ts text not null, state text not null);
  create table runs (
    id text primary key, parent_run_id text, mission_id text, task_id text, agent_id text not null,
    agent_version integer not null, provider text not null, model_requested text not null, model_reported text,
    session_id text, state text not null, cwd text, started_at text, ended_at text, error_code text, depth integer not null
  );
  create table approvals (
    id text primary key, run_id text not null, tool text not null, input text not null, risk text not null,
    reason text not null, state text not null, decision text, decided_by text, created_at text not null,
    decided_at text, expires_at text not null
  );
  create table policy_memory (
    id text primary key, scope text not null, scope_id text not null, tool text not null, input_hash text not null,
    decision text not null, created_at text not null, revoked_at text
  );
  create table usage_buckets (
    minute text not null, run_id text not null, provider text not null, model text not null, agent_id text not null,
    input integer not null default 0, output integer not null default 0, cache_read integer not null default 0,
    cache_write integer not null default 0, cost_reported real, cost_estimated real,
    primary key (minute, run_id, model)
  );
  create table memory (
    mission_id text not null, key text not null, value text not null, run_id text, updated_at text not null,
    primary key (mission_id, key)
  );
  create table model_registry (
    provider text not null, model_id text not null, context_window integer, source text not null,
    verified_at text, primary key (provider, model_id)
  );
  create table pricing (
    provider text not null, model_id text not null, input_per_mtok real, output_per_mtok real,
    cache_read_per_mtok real, cache_write_per_mtok real, source_note text, updated_at text not null,
    primary key (provider, model_id)
  );
  create table blobs (sha256 text primary key, size integer not null, data blob not null, created_at text not null);
  create table command_log (id text primary key, device_id text not null, type text not null, received_at text not null, ok integer not null);
  `,
];

export function openDb(file: string): DB {
  if (file !== ':memory:') mkdirSync(dirname(file), { recursive: true });
  const db = new Database(file);
  db.pragma('journal_mode = WAL');
  db.pragma('synchronous = NORMAL');
  db.pragma('foreign_keys = ON');
  db.pragma('busy_timeout = 5000');
  db.exec('create table if not exists schema_version (v integer not null)');
  const row = db.prepare('select v from schema_version').get() as { v: number } | undefined;
  let v = row?.v ?? 0;
  if (!row) db.prepare('insert into schema_version (v) values (0)').run();
  for (; v < MIGRATIONS.length; v++) {
    const sql = MIGRATIONS[v] as string;
    db.transaction(() => {
      db.exec(sql);
      db.prepare('update schema_version set v = ?').run(v + 1);
    })();
  }
  return db;
}

export function getMeta(db: DB, key: string): string | null {
  const r = db.prepare('select value from meta where key = ?').get(key) as { value: string } | undefined;
  return r?.value ?? null;
}

export function setMeta(db: DB, key: string, value: string): void {
  db.prepare('insert into meta (key, value) values (?, ?) on conflict(key) do update set value = excluded.value').run(key, value);
}
