import { useMemo, useState } from 'react';
import { NULL_TOOLS, PROVIDER_META, slugify, type AgentDefinition, type AgentDraft, type ProviderId } from '@null/protocol';
import { bridge } from '../bridge';
import { Button, Empty, Field, Input, Legend, Panel, ProviderTag, Select, Textarea, cx, human, run, useNullShallow } from '../ui';

const PROVIDERS: ProviderId[] = ['claude-code', 'gemini-cli', 'antigravity', 'sim'];
const TOOL_GROUPS = ['@read', '@write', '@shell', '@web'];
const PERM: Record<string, string> = { ask: 'Asks first', auto_edit: 'Auto-edit', read_only: 'Read-only', plan: 'Plan only' };

/** The Forge: list, create and edit agents and their sub-agent rosters (master prompt §27.5). */
export function Agents() {
  const agents = useNullShallow((s) => Object.values(s.agents).sort((a, b) => a.name.localeCompare(b.name)));
  const [editing, setEditing] = useState<AgentDefinition | 'new' | null>(null);

  if (editing) return <Forge agent={editing === 'new' ? null : editing} all={agents} onDone={() => setEditing(null)} />;

  return (
    <Panel
      className="h-full"
      title="Forge"
      right={
        <Button tone="primary" onClick={() => setEditing('new')}>
          New agent
        </Button>
      }
    >
      {agents.length === 0 && <Empty>No agents yet. Forge one to give a CLI a role, a prompt, tool limits and a sub-agent roster.</Empty>}
      {agents.map((a) => (
        <button key={a.id} onClick={() => setEditing(a)} className="block w-full border-b border-black px-4 py-3 text-left shadow-[0_1px_0_rgba(255,248,236,0.03)] transition-colors hover:bg-white/[0.03]">
          <div className="flex items-center gap-2">
            <span className="text-[13.5px] font-bold text-ink">{a.name}</span>
            <ProviderTag provider={a.provider} />
            <span className="num truncate text-[11px] text-ink-3">{a.model}</span>
            <span className="num ml-auto shrink-0 text-[11px] text-ink-3">v{a.version}</span>
          </div>
          {a.description && <div className="mt-1 line-clamp-2 text-[12px] leading-snug text-ink-2">{a.description}</div>}
          <div className="mt-2 flex flex-wrap gap-1">
            <Chip>{PERM[a.permissions.mode] ?? human(a.permissions.mode)}</Chip>
            {a.subagents.roster.length > 0 && <Chip>{a.subagents.roster.length} sub-agents</Chip>}
            {a.outputContract.kind === 'json' && <Chip>JSON output</Chip>}
            {a.tags.map((t) => (
              <Chip key={t}>{t}</Chip>
            ))}
          </div>
        </button>
      ))}
    </Panel>
  );
}

function Chip({ children }: { children: React.ReactNode }) {
  return <span className="rounded-[4px] border border-white/[0.07] bg-black/30 px-1.5 py-px text-[11px] text-ink-2">{children}</span>;
}

function toDraft(a: AgentDefinition | null): AgentDraft {
  if (a) {
    const { id: _i, version: _v, createdAt: _c, updatedAt: _u, ...rest } = a;
    return rest;
  }
  return {
    name: 'New Agent',
    slug: 'new-agent',
    description: '',
    provider: 'claude-code',
    model: 'sonnet',
    systemPrompt: 'You are a careful senior engineer. Make the smallest correct change, run the tests, and report exactly what you changed.',
    outputContract: { kind: 'free' },
    tools: { allow: ['@read', '@write'], deny: [], nullTools: ['report_progress', 'memory_get', 'memory_put', 'memory_list'] },
    permissions: { mode: 'ask', unsafe: false, pathScope: 'worktree', commandAllow: [], commandDeny: [] },
    limits: { maxTurns: 60, timeoutSec: 3600, inheritToSubagents: true },
    subagents: { roster: [], allowInline: false, mode: 'both', maxDepth: 2, maxFanout: 4 },
    mcpServers: [],
    appearance: { shell: 'anodized-black' },
    tags: [],
  };
}

function Forge({ agent, all, onDone }: { agent: AgentDefinition | null; all: AgentDefinition[]; onDone: () => void }) {
  const [d, setD] = useState<AgentDraft>(() => toDraft(agent));
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const models = useNullShallow((s) => s.providers[d.provider]?.models ?? []);
  const others = useMemo(() => all.filter((a) => a.id !== agent?.id), [all, agent]);
  const set = <K extends keyof AgentDraft>(k: K, v: AgentDraft[K]) => setD((x) => ({ ...x, [k]: v }));

  const save = async () => {
    setBusy(true);
    setErr(null);
    // When creating, keep the default deny list from the schema rather than an empty one.
    const draft = agent ? d : { ...d, permissions: { ...d.permissions, commandDeny: d.permissions.commandDeny.length ? d.permissions.commandDeny : undefined } };
    let failed = false;
    await run(bridge.command('agent.upsert', { agentId: agent?.id, draft: draft as AgentDraft }), (m) => {
      failed = true;
      setErr(m);
    });
    setBusy(false);
    if (!failed) onDone();
  };

  return (
    <Panel
      className="h-full"
      title={agent ? (<span>{agent.name} <span className="num font-normal text-ink-3">v{agent.version}</span></span>) : 'New agent'}
      right={
        <Button tone="ghost" className="!h-7" onClick={onDone}>
          All agents
        </Button>
      }
    >
      <div className="space-y-4 p-4">
        <div className="grid grid-cols-2 gap-3">
          <Field label="Name">
            <Input
              value={d.name}
              maxLength={48}
              onChange={(e) => setD((x) => ({ ...x, name: e.target.value, slug: agent ? x.slug : slugify(e.target.value) }))}
            />
          </Field>
          <Field label="Slug" hint="Used by @mentions and mission plans">
            <Input className="num !text-[12px]" value={d.slug} onChange={(e) => set('slug', e.target.value)} />
          </Field>
        </div>
        <Field label="Description">
          <Input value={d.description} maxLength={500} onChange={(e) => set('description', e.target.value)} />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Provider">
            <Select value={d.provider} onChange={(e) => set('provider', e.target.value as ProviderId)}>
              {PROVIDERS.map((p) => (
                <option key={p} value={p}>
                  {PROVIDER_META[p].label}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Model" hint={models.length ? `Known: ${models.slice(0, 4).join(', ')}` : 'Any model id your CLI accepts'}>
            <Input value={d.model} list="models" onChange={(e) => set('model', e.target.value)} />
            <datalist id="models">
              {models.map((m) => (
                <option key={m} value={m} />
              ))}
            </datalist>
          </Field>
        </div>
        <Field label="System prompt">
          <Textarea rows={8} value={d.systemPrompt} onChange={(e) => set('systemPrompt', e.target.value)} />
        </Field>

        <div className="space-y-1.5">
          <Legend>Native tools</Legend>
          <div className="flex flex-wrap gap-1.5">
            {TOOL_GROUPS.map((g) => (
              <Latch key={g} on={d.tools.allow.includes(g)} onClick={() => set('tools', { ...d.tools, allow: d.tools.allow.includes(g) ? d.tools.allow.filter((x) => x !== g) : [...d.tools.allow, g] })}>
                {g}
              </Latch>
            ))}
          </div>
          <Legend className="pt-2">Null tools</Legend>
          <div className="flex flex-wrap gap-1.5">
            {NULL_TOOLS.map((t) => (
              <Latch
                key={t}
                on={d.tools.nullTools.includes(t)}
                onClick={() => set('tools', { ...d.tools, nullTools: d.tools.nullTools.includes(t) ? d.tools.nullTools.filter((x) => x !== t) : [...d.tools.nullTools, t] })}
              >
                {t}
              </Latch>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <Field label="Permission mode" hint="Ask means every write and shell command waits for you">
            <Select value={d.permissions.mode} onChange={(e) => set('permissions', { ...d.permissions, mode: e.target.value as AgentDraft['permissions']['mode'] })}>
              <option value="ask">Ask</option>
              <option value="auto_edit">Auto-edit (still asks for shell)</option>
              <option value="read_only">Read-only</option>
              <option value="plan">Plan only</option>
            </Select>
          </Field>
          <Field label="Path scope">
            <Select value={d.permissions.pathScope} onChange={(e) => set('permissions', { ...d.permissions, pathScope: e.target.value as AgentDraft['permissions']['pathScope'] })}>
              <option value="worktree">Own worktree</option>
              <option value="workspace">Whole workspace</option>
              <option value="readonly">Read-only</option>
            </Select>
          </Field>
          <Field label="Max turns">
            <Input type="number" min={1} max={500} value={d.limits.maxTurns} onChange={(e) => set('limits', { ...d.limits, maxTurns: Number(e.target.value) })} />
          </Field>
          <Field label="Token budget" hint="Inherited by sub-agents">
            <Input
              type="number"
              min={1}
              placeholder="No limit"
              value={d.limits.maxTokens ?? ''}
              onChange={(e) => set('limits', { ...d.limits, maxTokens: e.target.value ? Number(e.target.value) : undefined })}
            />
          </Field>
        </div>

        <div className="space-y-1.5">
          <Legend>Sub-agent roster</Legend>
          <p className="text-[11.5px] text-ink-3">Agents this one may hand work to through the Null delegate tool.</p>
          <div className="flex flex-wrap gap-1.5">
            {others.map((o) => (
              <Latch
                key={o.id}
                on={d.subagents.roster.includes(o.id)}
                onClick={() =>
                  set('subagents', {
                    ...d.subagents,
                    roster: d.subagents.roster.includes(o.id) ? d.subagents.roster.filter((x) => x !== o.id) : [...d.subagents.roster, o.id],
                  })
                }
              >
                {o.name}
              </Latch>
            ))}
          </div>
          <div className="grid grid-cols-2 gap-3 pt-1">
            <Field label="Max depth">
              <Input type="number" min={0} max={5} value={d.subagents.maxDepth} onChange={(e) => set('subagents', { ...d.subagents, maxDepth: Number(e.target.value) })} />
            </Field>
            <Field label="Max fan-out">
              <Input type="number" min={0} max={12} value={d.subagents.maxFanout} onChange={(e) => set('subagents', { ...d.subagents, maxFanout: Number(e.target.value) })} />
            </Field>
          </div>
        </div>

        {err && <div className="text-[12px] text-bad">{err}</div>}
        <div className="flex gap-2">
          <Button tone="primary" disabled={busy} onClick={() => void save()}>
            {agent ? 'Save new version' : 'Forge agent'}
          </Button>
          {agent && (
            <Button
              tone="danger"
              onClick={() => {
                void bridge.command('agent.delete', { agentId: agent.id }).then(onDone);
              }}
            >
              Delete
            </Button>
          )}
        </div>
      </div>
    </Panel>
  );
}

function Latch({ on, onClick, children }: { on: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={on}
      data-down={on}
      className={cx('key flex h-7 items-center gap-1.5 rounded-[5px] px-2 text-[11.5px]', on ? 'text-xenon' : 'text-ink-3 hover:text-ink-2')}
    >
      <span className={cx('led !h-[5px] !w-[5px]', !on && 'led-off')} style={{ color: '#f4f1ea' }} />
      <span className={/^[@a-z_]+$/.test(String(children)) ? 'num text-[11px]' : undefined}>{children}</span>
    </button>
  );
}
