import { useEffect, useMemo, useState } from 'react';
import QRCode from 'qrcode';
import { fmtDuration } from '@null/protocol';
import { bridge } from '../bridge';
import { Button, Empty, Field, Input, Panel, Select, cx, run, useNull, useNullShallow } from '../ui';

type RelayKind = 'built-in' | 'null-relay' | 'supabase';
interface LocalAddress {
  address: string;
  iface: string;
  kind: 'tailscale' | 'lan' | 'virtual';
}
interface RelayInfo {
  config: { enabled: boolean; kind: RelayKind; url: string; anonKey?: string; port?: number };
  identity: { id: string; name: string; fingerprint: string };
  hosting: { port: number; lastOutside: { ip: string; at: string } | null } | null;
  addresses: LocalAddress[];
}

const ADDRESS_LABEL: Record<LocalAddress['kind'], string> = { tailscale: 'Tailscale · works anywhere', lan: 'same Wi-Fi / LAN', virtual: 'virtual adapter · this PC only' };

/** The kind to show first: what is saved, or the built-in relay for a fresh install. */
const initialKind = (r: RelayInfo | null): RelayKind => (r && (r.config.enabled || r.config.url) ? r.config.kind : 'built-in');
const hostOf = (url: string): string => /^wss?:\/\/([^:/]+)/.exec(url)?.[1] ?? '';

const CAPS = [
  { id: 'observe', label: 'Observe', hint: 'See runs, tokens and the vault' },
  { id: 'operate', label: 'Operate', hint: 'Start, message and cancel runs' },
  { id: 'approve', label: 'Approve', hint: 'Answer tool approvals (high risk needs biometrics)' },
] as const;

const STATE_COLOR: Record<string, string> = { online: '#7CF2B4', connecting: '#FFC764', offline: '#FF6B6B', disabled: '#8B8D94' };

/** Remote devices: relay settings, pairing (QR + 6-digit check) and the device list. */
export function Devices() {
  const relay = useNullShallow((s) => s.relay);
  const pairing = useNullShallow((s) => s.pairing);
  const devices = useNullShallow((s) => s.devices);
  const [info, setInfo] = useState<RelayInfo | null>((bridge.snapshot as unknown as { relay?: RelayInfo })?.relay ?? null);
  const [kind, setKind] = useState<RelayKind>(initialKind(info));
  const [url, setUrl] = useState(info?.config.kind === 'built-in' ? '' : (info?.config.url ?? ''));
  const [address, setAddress] = useState(info?.config.kind === 'built-in' ? hostOf(info.config.url) : '');
  const [port, setPort] = useState(String(info?.config.port ?? 7800));
  const [anonKey, setAnonKey] = useState('');
  const [msg, setMsg] = useState<string | null>(null);
  const [offer, setOffer] = useState<{ code: string; svg: string; expiresAt: number } | null>(null);
  const [caps, setCaps] = useState<Record<string, boolean>>({ observe: true, operate: true, approve: true });
  const [now, setNow] = useState(Date.now());

  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);

  const refresh = async () => {
    await bridge.refresh();
    const r = (bridge.snapshot as unknown as { relay?: RelayInfo })?.relay ?? null;
    setInfo(r);
    return r;
  };
  useEffect(() => {
    void refresh().then((r) => {
      if (!r) return;
      setKind(initialKind(r));
      if (r.config.kind === 'built-in') {
        setAddress(hostOf(r.config.url) || r.addresses[0]?.address || '');
        setPort(String(r.config.port ?? 7800));
      } else {
        setUrl(r.config.url);
        setAddress(r.addresses[0]?.address ?? '');
      }
    });
  }, []);

  // A pairing code is useless once it expires or a phone was approved with it.
  useEffect(() => {
    if (offer && now > offer.expiresAt) setOffer(null);
  }, [now, offer]);
  const pending = useMemo(() => Object.entries(pairing), [pairing]);
  const list = useMemo(() => Object.entries(devices).sort(([, a], [, b]) => Number(a.revoked) - Number(b.revoked) || a.name.localeCompare(b.name)), [devices]);

  const portNum = Number(port);
  const builtInUrl = address && Number.isInteger(portNum) ? `ws://${address}:${portNum}` : '';
  const target = kind === 'built-in' ? builtInUrl : url.trim();

  const save = async (enabled: boolean) => {
    setMsg(null);
    const payload = {
      enabled,
      kind,
      url: target,
      ...(kind === 'built-in' ? { port: portNum } : {}),
      ...(kind === 'supabase' && anonKey.trim() ? { anonKey: anonKey.trim() } : {}),
    };
    const r = await run(bridge.command('relay.configure', payload), setMsg);
    if (r !== null) {
      setAnonKey('');
      setOffer(null);
      await refresh();
      setMsg(enabled ? 'Relay saved.' : 'Relay turned off.');
    }
  };

  const startPairing = async () => {
    setMsg(null);
    const r = await run<{ code: string; expiresAt: string }>(bridge.command('device.pair.start', {}), setMsg);
    if (!r) return;
    const svg = await QRCode.toString(r.code, { type: 'svg', errorCorrectionLevel: 'M', margin: 1, color: { dark: '#0A0B0D', light: '#F4F1EA' } });
    setOffer({ code: r.code, svg, expiresAt: Date.parse(r.expiresAt) });
  };

  const resolve = async (requestId: string, decision: 'approve' | 'reject') => {
    const granted = CAPS.filter((c) => caps[c.id]).map((c) => c.id);
    const r = await run(bridge.command('device.pair.resolve', { requestId, decision, caps: granted }), setMsg);
    if (r !== null || decision === 'reject') setOffer(null);
  };

  const revoke = async (deviceId: string, name: string) => {
    if (!confirm(`Remove ${name}? It will be disconnected and must be paired again.`)) return;
    await run(bridge.command('device.revoke', { deviceId }), setMsg);
  };

  const enabled = !!info?.config.enabled;

  return (
    <Panel
      className="h-full"
      title="Devices"
      right={
        <span className="inline-flex items-center gap-1.5 font-mono text-[10px] tracking-[0.12em] uppercase" style={{ color: STATE_COLOR[relay.state] }}>
          <span className="h-1.5 w-1.5 rounded-full" style={{ background: STATE_COLOR[relay.state] }} />
          relay {relay.state}
        </span>
      }
    >
      <div className="space-y-5 p-4">
        <section className="space-y-2.5">
          <span className="label">Relay</span>
          <p className="text-[11px] leading-relaxed text-ink-3">
            Your phone reaches this desktop through a relay. Everything is end-to-end encrypted; the relay only forwards ciphertext. <span className="text-ink-2">This PC</span> runs the relay inside
            Null: pick the address your phone can reach. Or point at your own <span className="font-mono text-ink-2">null-relay</span> (behind wss://), or a Supabase project with the Null migration
            applied.
          </p>
          <div className="grid grid-cols-[130px_1fr] gap-2">
            <Select value={kind} onChange={(e) => setKind(e.target.value as RelayKind)}>
              <option value="built-in">This PC</option>
              <option value="null-relay">null-relay</option>
              <option value="supabase">Supabase</option>
            </Select>
            {kind === 'built-in' ? (
              <div className="grid grid-cols-[1fr_76px] gap-2">
                <Select value={address} onChange={(e) => setAddress(e.target.value)}>
                  {!info?.addresses.length && <option value="">No network found</option>}
                  {address && !info?.addresses.some((a) => a.address === address) && <option value={address}>{address} · saved</option>}
                  {info?.addresses.map((a) => (
                    <option key={a.address} value={a.address}>
                      {a.address} · {ADDRESS_LABEL[a.kind]} ({a.iface})
                    </option>
                  ))}
                </Select>
                <Input value={port} onChange={(e) => setPort(e.target.value.replace(/\D/g, '').slice(0, 5))} placeholder="7800" aria-label="Port" />
              </div>
            ) : (
              <Input value={url} onChange={(e) => setUrl(e.target.value)} placeholder={kind === 'supabase' ? 'https://<project>.supabase.co' : 'wss://relay.example.com'} />
            )}
          </div>
          {kind === 'built-in' && (
            <div className="space-y-1 text-[11px] leading-relaxed text-ink-3">
              <p>
                Phones will connect to <span className="font-mono text-ink-2">{builtInUrl || '—'}</span>. Use the Tailscale address if your phone has Tailscale; otherwise the phone must be on the same
                Wi-Fi (guest networks and some hotspots block this).
              </p>
              <p>The first time, Windows asks whether Null may accept network connections: allow it on private networks. Stop any null-relay you started in a terminal first, or use another port.</p>
            </div>
          )}
          {kind === 'supabase' && (
            <Field label="Anon / publishable key" hint="Never paste the service_role key. Null refuses it.">
              <Input type="password" value={anonKey} onChange={(e) => setAnonKey(e.target.value)} placeholder={info?.config.anonKey ? 'saved — leave blank to keep' : 'eyJ… or sb_publishable_…'} autoComplete="off" />
            </Field>
          )}
          <div className="flex gap-2">
            <Button tone="primary" disabled={!target || (kind === 'built-in' && !(portNum >= 1024 && portNum <= 65535))} onClick={() => void save(true)}>
              {enabled ? 'Save & reconnect' : 'Turn on'}
            </Button>
            {enabled && (
              <Button tone="ghost" onClick={() => void save(false)}>
                Turn off
              </Button>
            )}
          </div>
          {relay.detail && (relay.state !== 'online' || info?.config.kind === 'built-in') && (
            <div className={cx('font-mono text-[11px]', relay.state === 'offline' ? 'text-bad' : 'text-ink-3')}>{relay.detail}</div>
          )}
          {info && (
            <div className="font-mono text-[10.5px] text-ink-3">
              this desktop · {info.identity.name} · key <span className="text-ink-2">{info.identity.fingerprint}</span>
            </div>
          )}
        </section>

        <section className="space-y-2.5">
          <div className="flex items-center justify-between">
            <span className="label">Pair a phone</span>
            <Button disabled={relay.state === 'disabled'} onClick={() => void startPairing()}>
              {offer ? 'New code' : 'Show code'}
            </Button>
          </div>
          {relay.state === 'disabled' && <div className="text-[11px] text-ink-3">Turn on a relay first.</div>}
          {offer && (
            <div className="flex gap-3">
              <div className="h-[168px] w-[168px] shrink-0 overflow-hidden rounded-lg" dangerouslySetInnerHTML={{ __html: offer.svg }} />
              <div className="min-w-0 space-y-2 text-[11.5px] text-ink-2">
                <p>Open Null on your phone and scan this code, or paste it:</p>
                <button
                  className="no-drag block w-full truncate rounded border border-white/10 bg-black/40 px-2 py-1 text-left font-mono text-[10px] text-ink-3 hover:text-ink"
                  onClick={() => void navigator.clipboard.writeText(offer.code).then(() => setMsg('Code copied.'))}
                  title="Copy"
                >
                  {offer.code}
                </button>
                <p className="font-mono text-[10.5px] text-ink-3">expires in {fmtDuration(Math.max(0, offer.expiresAt - now))} · single use</p>
                <p className="text-[11px] text-ink-3">The QR holds a one-time secret. Don't share it or screenshot it into chats.</p>
              </div>
            </div>
          )}

          {pending.map(([requestId, p]) => (
            <div key={requestId} className="space-y-2.5 rounded-lg border border-xenon/30 bg-xenon/[0.04] p-3">
              <div className="flex items-baseline justify-between">
                <span className="text-[13px] text-ink">
                  {p.name} <span className="text-ink-3">· {p.platform}</span>
                </span>
                <span className="font-mono text-[10px] text-ink-3">{fmtDuration(Math.max(0, Date.parse(p.expiresAt) - now))}</span>
              </div>
              <div className="text-center">
                <div className="label">Same code on the phone?</div>
                <div className="font-mono text-[30px] tracking-[0.3em] text-xenon">{p.sas}</div>
                <div className="font-mono text-[10px] text-ink-3">device key {p.fingerprint}</div>
              </div>
              <div className="space-y-1">
                {CAPS.map((c) => (
                  <label key={c.id} className="flex items-center gap-2 text-[11.5px] text-ink-2">
                    <input type="checkbox" checked={!!caps[c.id]} onChange={(e) => setCaps((x) => ({ ...x, [c.id]: e.target.checked }))} />
                    <span className="text-ink">{c.label}</span> <span className="text-ink-3">{c.hint}</span>
                  </label>
                ))}
                <div className="text-[10.5px] text-ink-3">Settings, agents and workspaces can only be changed on the desktop.</div>
              </div>
              <div className="flex gap-2">
                <Button tone="primary" disabled={!caps.observe} onClick={() => void resolve(requestId, 'approve')}>
                  Codes match — pair
                </Button>
                <Button tone="danger" onClick={() => void resolve(requestId, 'reject')}>
                  Reject
                </Button>
              </div>
            </div>
          ))}
        </section>

        <section className="space-y-2">
          <span className="label">Paired devices</span>
          {list.length === 0 && <Empty>No phones paired yet.</Empty>}
          {list.map(([id, d]) => (
            <div key={id} className={cx('rounded-lg border border-white/[0.06] bg-black/30 p-3', d.revoked && 'opacity-45')}>
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-2 text-[12.5px] text-ink">
                  <span className="h-1.5 w-1.5 rounded-full" style={{ background: d.revoked ? '#8B8D94' : d.online ? '#7CF2B4' : '#5A5D66' }} />
                  {d.name}
                  <span className="text-ink-3">· {d.platform}</span>
                </span>
                {d.revoked ? (
                  <span className="font-mono text-[10px] text-ink-3 uppercase">revoked</span>
                ) : (
                  <Button tone="danger" className="!h-6" onClick={() => void revoke(id, d.name)}>
                    Revoke
                  </Button>
                )}
              </div>
              <div className="mt-1 font-mono text-[10.5px] text-ink-3">
                {d.caps.join(' · ')} · key {d.fingerprint}
                {d.lastSeenAt && !d.online && ` · seen ${fmtDuration(Math.max(0, now - Date.parse(d.lastSeenAt)))} ago`}
              </div>
            </div>
          ))}
        </section>

        {msg && <div className="font-mono text-[11px] text-ink-2">{msg}</div>}
      </div>
    </Panel>
  );
}
