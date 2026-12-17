import { useState } from 'react';
import { PROVIDER_META } from '@null/protocol';
import { bridge } from '../bridge';
import { Button, MOD, Field, ProviderTag, Select, Textarea, run, useNullShallow } from '../ui';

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
    <div className="absolute inset-0 flex items-start justify-center bg-black/55 pt-[14vh] backdrop-blur-[2px]" onClick={onClose}>
      <div role="dialog" aria-label="Launch a run" className="glass w-[620px] overflow-hidden rounded-[12px]" onClick={(e) => e.stopPropagation()}>
        <header className="plate flex h-11 items-center justify-between px-5">
          <h2 className="title">Launch a run</h2>
          {agent && <ProviderTag provider={agent.provider} />}
        </header>
        <div className="space-y-4 p-5">
        <div className="grid grid-cols-2 gap-3">
          <Field label="Agent">
            <Select value={agentId} onChange={(e) => setAgentId(e.target.value)}>
              {agents.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name} ({PROVIDER_META[a.provider].label}, {a.model})
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Workspace" hint={workspaces.length ? undefined : 'Add a folder in Health to run against a repo.'}>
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
            placeholder="Describe the job. Be specific about files, constraints and what done looks like."
          />
        </Field>
        {unavailable && (
          <div className="flex gap-2 rounded-[6px] border border-sodium/25 bg-sodium/[0.07] p-2.5 text-[12px] leading-snug text-sodium">
            <span className="led mt-1 shrink-0" style={{ color: '#ff9a3c' }} />
            <span>
            {PROVIDER_META[agent.provider].label} is {prov?.installed ? 'installed but has no headless mode' : 'not installed'} on this machine. The run will fail. Install it or pick another agent.</span>
          </div>
        )}
        {err && <div className="text-[12px] text-bad">{err}</div>}
        </div>
        <footer className="flex items-center justify-end gap-2 border-t border-black px-5 py-3 shadow-[inset_0_1px_0_rgba(255,248,236,0.04)]">
          <span className="mr-auto text-[11.5px] text-ink-3">Runs start in the vault and stream here and to your phone.</span>
          <Button tone="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button tone="primary" disabled={!agentId || !prompt.trim() || busy} onClick={() => void start()}>
            {busy ? 'Starting' : 'Start run'}
            <kbd className="num rounded-[3px] border border-black/20 bg-black/[0.07] px-1 text-[10px] font-normal">{MOD}↵</kbd>
          </Button>
        </footer>
      </div>
    </div>
  );
}
