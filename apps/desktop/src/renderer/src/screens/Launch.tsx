import { useState } from 'react';
import { PROVIDER_META } from '@null/protocol';
import { bridge } from '../bridge';
import { Button, MOD, Field, Select, Textarea, run, useNullShallow } from '../ui';

/** ⌘K: start a run with any agent, against any workspace. */
export function Launch({ onClose, onStarted }: { onClose: () => void; onStarted: (runId: string) => void }) {
  const agents = useNullShallow((s) => Object.values(s.agents).sort((a, b) => a.name.localeCompare(b.name)));
  const providers = useNullShallow((s) => s.providers);
  const workspaces = bridge.snapshot?.workspaces ?? [];
  const [agentId, setAgentId] = useState(agents[0]?.id ?? '');
  const [workspaceId, setWorkspaceId] = useState<string>(workspaces[0]?.id ?? '');
  const [prompt, setPrompt] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const agent = agents.find((a) => a.id === agentId);
  const prov = agent ? providers[agent.provider] : undefined;
  const unavailable = agent && agent.provider !== 'sim' && (!prov?.installed || !prov.headless);

  const start = async () => {
    setBusy(true);
    setErr(null);
    const data = await run<{ runId: string }>(bridge.command('run.start', { agentId, workspaceId: workspaceId || null, prompt }), setErr);
    setBusy(false);
    if (data?.runId) {
      onStarted(data.runId);
      onClose();
    }
  };

  return (
    <div className="absolute inset-0 flex items-start justify-center bg-black/40 pt-[14vh]" onClick={onClose}>
      <div className="glass w-[620px] space-y-3 rounded-xl p-5" onClick={(e) => e.stopPropagation()}>
        <div className="label !text-ink">Launch a run</div>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Agent">
            <Select value={agentId} onChange={(e) => setAgentId(e.target.value)}>
              {agents.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name} — {PROVIDER_META[a.provider].short} · {a.model}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Workspace" hint={workspaces.length ? undefined : 'No workspace yet: add one in Health.'}>
            <Select value={workspaceId} onChange={(e) => setWorkspaceId(e.target.value)}>
              <option value="">Scratch (no repo)</option>
              {workspaces.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.name}
                </option>
              ))}
            </Select>
          </Field>
        </div>
        <Field label="Prompt">
          <Textarea
            autoFocus
            rows={6}
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && (e.metaKey || e.ctrlKey) && prompt.trim()) void start();
            }}
            placeholder="What should this agent do?"
          />
        </Field>
        {unavailable && (
          <div className="text-[12px] text-sodium">
            {PROVIDER_META[agent.provider].label} is {prov?.installed ? 'installed but has no headless mode' : 'not installed'} on this machine. Null will report the run as failed.
          </div>
        )}
        {err && <div className="font-mono text-[11px] text-bad">{err}</div>}
        <div className="flex justify-end gap-2">
          <Button tone="ghost" onClick={onClose}>
            Esc
          </Button>
          <Button tone="primary" disabled={!agentId || !prompt.trim() || busy} onClick={() => void start()}>
            Start {MOD}↵
          </Button>
        </div>
      </div>
    </div>
  );
}
