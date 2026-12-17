import { useEffect, useState } from 'react';
import { COLORS } from '@null/protocol';
import { pendingApprovals } from '@null/state';
import { bridge } from '../bridge';
import { Button, cx, useNullShallow } from '../ui';

/** Bottom approval tray (moves beside an open side panel so it never covers it): first responder (desktop or phone) wins. */
export function Approvals({ beside = false }: { beside?: boolean }) {
  const list = useNullShallow((s) => pendingApprovals(s));
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  if (list.length === 0 || new URLSearchParams(location.search).has('noapprovals')) return null;
  const a = list[0];
  if (!a) return null;
  const left = Math.max(0, Math.round((Date.parse(a.expiresAt) - now) / 1000));
  const riskColor = a.risk === 'high' ? COLORS.red : a.risk === 'medium' ? COLORS.sodium : COLORS.green;

  const resolve = (decision: 'allow' | 'deny', remember: 'once' | 'run' | 'agent' = 'once') =>
    void bridge.command('approval.resolve', { approvalId: a.id, decision, remember });

  return (
    <div role="alertdialog" aria-label="Approval required" className={cx('glass absolute bottom-5 rounded-xl border-sodium/30 p-4', beside ? 'left-[608px] w-[min(640px,calc(100%-624px))]' : 'left-1/2 w-[640px] -translate-x-1/2')}>
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <span className="h-2 w-2 animate-pulse rounded-full bg-sodium" />
          <span className="label !text-sodium">Approval · {a.agentName}</span>
          <span className="rounded border px-1.5 font-mono text-[9.5px] tracking-[0.12em] uppercase" style={{ color: riskColor, borderColor: `${riskColor}66` }}>
            {a.risk} risk
          </span>
        </div>
        <span className="font-mono text-[11px] text-ink-3">
          {list.length > 1 ? `+${list.length - 1} more · ` : ''}auto-deny in {Math.floor(left / 60)}:{String(left % 60).padStart(2, '0')}
        </span>
      </div>
      <div className="mt-2 font-mono text-[12px] text-ink">{a.tool}</div>
      <pre className="mt-1 max-h-32 overflow-auto rounded-md bg-black/50 p-2.5 font-mono text-[11px] whitespace-pre-wrap text-ink-2 select-text">{a.preview}</pre>
      <div className="mt-1 text-[11px] text-ink-3">{a.reason}</div>
      <div className="mt-3 flex gap-2">
        <Button tone="primary" onClick={() => resolve('allow')}>
          Allow once
        </Button>
        <Button onClick={() => resolve('allow', 'run')}>Allow for this run</Button>
        <Button className={cx(a.risk === 'high' && 'hidden')} onClick={() => resolve('allow', 'agent')} title="Never offered for high-risk actions">
          Always for agent
        </Button>
        <div className="flex-1" />
        <Button tone="danger" onClick={() => resolve('deny')}>
          Deny
        </Button>
      </div>
    </div>
  );
}
