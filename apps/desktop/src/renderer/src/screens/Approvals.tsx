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
  const total = Math.max(1, Math.round((Date.parse(a.expiresAt) - Date.parse(a.createdAt)) / 1000));
  const riskColor = a.risk === 'high' ? COLORS.red : a.risk === 'medium' ? COLORS.sodium : COLORS.green;
  const riskText = a.risk === 'high' ? 'High risk' : a.risk === 'medium' ? 'Medium risk' : 'Low risk';

  const resolve = (decision: 'allow' | 'deny', remember: 'once' | 'run' | 'agent' = 'once') =>
    void bridge.command('approval.resolve', { approvalId: a.id, decision, remember });

  return (
    <div
      role="alertdialog"
      aria-label={`${a.agentName} wants to run ${a.tool}`}
      className={cx('glass absolute bottom-5 overflow-hidden rounded-[10px]', beside ? 'left-[628px] w-[min(640px,calc(100%-644px))]' : 'left-1/2 w-[640px] -translate-x-1/2')}
    >
      {/* Hazard edge: the sheet is lit from its top by the sodium lamp. */}
      <div className="h-[3px] bg-sodium shadow-[0_0_14px_rgba(255,154,60,0.7)]" />
      <div className="p-4 pt-3.5">
        <div className="flex items-start justify-between gap-4">
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-[11.5px] text-sodium">
              <span className="led led-pulse" style={{ color: COLORS.sodium }} />
              <span>
                Waiting for you{list.length > 1 && <span className="text-ink-3">{`, ${list.length - 1} more queued`}</span>}
              </span>
            </div>
            <h2 className="mt-1 truncate text-[16px] font-bold text-ink">
              {a.agentName} wants to use <span className="num font-normal text-xenon">{a.tool}</span>
            </h2>
          </div>
          <div className="shrink-0 text-right">
            <span className="lamp lamp-on" style={{ ['--lamp' as string]: riskColor }}>
              {riskText}
            </span>
            <div className="num mt-1.5 text-[11px] text-ink-3" title="Denied automatically when this reaches zero">
              Auto-deny {Math.floor(left / 60)}:{String(left % 60).padStart(2, '0')}
            </div>
          </div>
        </div>
        <pre className="well num mt-3 max-h-36 overflow-auto rounded-[6px] p-3 text-[11.5px] leading-relaxed whitespace-pre-wrap text-ink-2 select-text">{a.preview}</pre>
        {a.reason && <p className="mt-2 text-[12px] text-ink-3">{a.reason}</p>}
        <div className="well mt-3 h-[3px] overflow-hidden rounded-full !border-0">
          <div className="h-full bg-sodium/70 transition-[width] duration-1000 ease-linear" style={{ width: `${Math.min(100, (left / total) * 100)}%` }} />
        </div>
        <div className="mt-3 flex gap-2">
          <Button tone="primary" onClick={() => resolve('allow')}>
            Allow once
          </Button>
          <Button onClick={() => resolve('allow', 'run')}>Allow for this run</Button>
          <Button className={cx(a.risk === 'high' && 'hidden')} onClick={() => resolve('allow', 'agent')} title="Never offered for high-risk actions">
            Always allow for this agent
          </Button>
          <div className="flex-1" />
          <Button tone="danger" onClick={() => resolve('deny')}>
            Deny
          </Button>
        </div>
      </div>
    </div>
  );
}
