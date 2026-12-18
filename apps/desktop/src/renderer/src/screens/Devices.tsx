import { useEffect, useMemo, useState } from 'react';
import QRCode from 'qrcode';
import { fmtDuration } from '@null/protocol';
import { bridge } from '../bridge';
import { Button, Empty, Field, Input, Legend, Panel, Select, Toggle, cx, human, run, useNull, useNullShallow } from '../ui';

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

const ADDRESS_LABEL: Record<LocalAddress['kind'], string> = { tailscale: 'Tailscale, works anywhere', lan: 'same Wi-Fi or LAN', virtual: 'virtual adapter, this PC only' };

/** The kind to show first: what is saved, or the cloud relay for a fresh install. */
const initialKind = (r: RelayInfo | null): RelayKind => (r && (r.config.enabled || r.config.url) ? r.config.kind : 'null-relay');
/** How a saved relay address is shown: the https form the deploy step prints. */
const displayUrl = (u: string): string => u.replace(/^wss:\/\//, 'https://');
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
  const [url, setUrl] = useState(info?.config.kind === 'null-relay' ? displayUrl(info.config.url) : info?.config.kind === 'supabase' ? info.config.url : '');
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
        setUrl(r.config.kind === 'null-relay' ? displayUrl(r.config.url) : r.config.url);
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
        <span className="inline-flex items-center gap-1.5 text-[11.5px]" style={{ color: STATE_COLOR[relay.state] }}>
          <span className={cx('led', relay.state === 'disabled' && 'led-off', relay.state === 'connecting' && 'led-pulse')} style={{ color: STATE_COLOR[relay.state] }} />
          Relay {relay.state}
        </span>
      }
    >
      <div className="space-y-6 p-4">
        <section className="space-y-2.5">
          <Legend>Relay</Legend>
          <p className="text-[11.5px] leading-relaxed text-ink-3">
            Your phone reaches this desktop through a relay. Everything is end-to-end encrypted; the relay only forwards ciphertext. <span className="text-ink-2">Cloud</span> works on any
            network with no Tailscale or firewall setup. <span className="text-ink-2">This PC</span> needs the phone on the same Wi-Fi or on Tailscale.
          </p>
          <div className="grid grid-cols-[130px_1fr] gap-2">
            <Select value={kind} onChange={(e) => setKind(e.target.value as RelayKind)}>
              <option value="null-relay">Cloud</option>
              <option value="built-in">This PC</option>
              <option value="supabase">Supabase</option>
            </Select>
            {kind === 'built-in' ? (
              <div className="grid grid-cols-[1fr_76px] gap-2">
                <Select value={address} onChange={(e) => setAddress(e.target.value)}>
                  {!info?.addresses.length && <option value="">No network found</option>}
                  {address && !info?.addresses.some((a) => a.address === address) && <option value={address}>{address} (saved)</option>}
                  {info?.addresses.map((a) => (
                    <option key={a.address} value={a.address}>
                      {a.address}, {ADDRESS_LABEL[a.kind]} ({a.iface})
                    </option>
                  ))}
                </Select>
                <Input className="num" value={port} onChange={(e) => setPort(e.target.value.replace(/\D/g, '').slice(0, 5))} placeholder="7800" aria-label="Port" />
              </div>
            ) : (
              <Input value={url} onChange={(e) => setUrl(e.target.value)} placeholder={kind === 'supabase' ? 'https://<project>.supabase.co' : 'https://null-relay.<you>.workers.dev'} spellCheck={false} />
            )}
          </div>
          {kind === 'built-in' && (
            <div className="space-y-1.5 text-[11.5px] leading-relaxed text-ink-3">
              <p>
                Phones will connect to <span className="num text-ink-2">{builtInUrl || 'nothing yet'}</span>. Use the Tailscale address if your phone has Tailscale; otherwise the phone must be on the same
                Wi-Fi (guest networks and some hotspots block this).
              </p>
              <p>The first time, Windows asks whether Null may accept network connections: allow it on private networks. Stop any null-relay you started in a terminal first, or use another port.</p>
            </div>
          )}
          {kind === 'null-relay' && (
            <p className="text-[11.5px] leading-relaxed text-ink-3">
              Paste the address of your relay. To get one, deploy it once to your free Cloudflare account: in the Null folder run <span className="num text-ink-2">pnpm relay:deploy</span> and copy the
              <span className="num text-ink-2"> https://…workers.dev</span> address it prints. Your phone picks it up from the pairing code.
            </p>
          )}
          {kind === 'supabase' && (
            <Field label="Anon or publishable key" hint="Never paste the service_role key. Null refuses it.">
              <Input type="password" value={anonKey} onChange={(e) => setAnonKey(e.target.value)} placeholder={info?.config.anonKey ? 'Saved. Leave blank to keep it.' : 'eyJ… or sb_publishable_…'} autoComplete="off" />
            </Field>
          )}
          <div className="flex gap-2">
            <Button tone="primary" disabled={!target || (kind === 'built-in' && !(portNum >= 1024 && portNum <= 65535))} onClick={() => void save(true)}>
              {enabled ? 'Save and reconnect' : 'Turn on relay'}
            </Button>
            {enabled && (
              <Button tone="ghost" onClick={() => void save(false)}>
                Turn off
              </Button>
            )}
          </div>
          {relay.detail && relay.state !== 'disabled' && (relay.state !== 'online' || info?.config.kind === 'built-in') && (
            <div className={cx('text-[12px]', relay.state === 'offline' ? 'text-bad' : 'text-ink-3')}>{relay.detail}</div>
          )}
          {info && (
            <div className="text-[11.5px] text-ink-3">
              This desktop is <span className="text-ink-2">{info.identity.name}</span>, key <span className="num text-ink-2">{info.identity.fingerprint}</span>
            </div>
          )}
        </section>

        <section className="space-y-2.5">
          <Legend
            right={
              <Button className="!h-7" disabled={relay.state === 'disabled'} onClick={() => void startPairing()}>
                {offer ? 'New code' : 'Show pairing code'}
              </Button>
            }
          >
            Pair a phone
          </Legend>
          {relay.state === 'disabled' && <div className="text-[12px] text-ink-3">Turn on the relay first. Pairing travels through it.</div>}
          {offer && (
            <div className="flex gap-3">
              <div className="key shrink-0 rounded-[10px] p-2">
                <div className="h-[160px] w-[160px] overflow-hidden rounded-[4px]" dangerouslySetInnerHTML={{ __html: offer.svg }} />
              </div>
              <div className="min-w-0 space-y-2 text-[12px] text-ink-2">
                <p>Open Null on your phone and scan this code, or paste it:</p>
                <button
                  className="well no-drag block w-full truncate rounded-[5px] px-2 py-1 text-left font-mono text-[10.5px] text-ink-3 hover:text-ink"
                  onClick={() => void navigator.clipboard.writeText(offer.code).then(() => setMsg('Code copied.'))}
                  title="Copy the code"
                >
                  {offer.code}
                </button>
                <p className="text-[11.5px] text-ink-3">
                  Expires in <span className="num text-ink-2">{fmtDuration(Math.max(0, offer.expiresAt - now))}</span>. Works once.
                </p>
                <p className="text-[11.5px] text-ink-3">The QR holds a one-time secret. Don't share it or screenshot it into chats.</p>
              </div>
            </div>
          )}

          {pending.map(([requestId, p]) => (
            <div key={requestId} className="well space-y-3 rounded-[8px] p-3.5">
              <div className="flex items-baseline justify-between">
                <span className="text-[13.5px] font-bold text-ink">
                  {p.name} <span className="font-normal text-ink-3">{p.platform}</span>
                </span>
                <span className="num text-[11px] text-ink-3">{fmtDuration(Math.max(0, Date.parse(p.expiresAt) - now))}</span>
              </div>
              <div className="text-center">
                <div className="label">Does the phone show the same six digits?</div>
                <div className="mt-2 flex justify-center gap-1.5" aria-label={`Code ${p.sas.split('').join(' ')}`}>
                  {p.sas.split('').map((ch, i) => (
                    <span key={i} className={cx('relative flex h-[46px] w-[34px] items-center justify-center overflow-hidden rounded-[4px] bg-[#141312] shadow-[inset_0_1px_0_rgba(255,255,255,0.06),0_2px_4px_rgba(0,0,0,0.8)]', i === 3 && 'ml-2')}>
                      <span className="num text-[26px] text-xenon">{ch}</span>
                      <span className="absolute inset-x-0 top-1/2 h-px bg-black/90" />
                    </span>
                  ))}
                </div>
                <div className="mt-2 text-[11px] text-ink-3">
                  Device key <span className="num">{p.fingerprint}</span>
                </div>
              </div>
              <div className="space-y-2">
                {CAPS.map((c) => (
                  <Toggle key={c.id} checked={!!caps[c.id]} onChange={(v) => setCaps((x) => ({ ...x, [c.id]: v }))}>
                    <span className="text-ink">{c.label}</span> <span className="text-ink-3">{c.hint}</span>
                  </Toggle>
                ))}
                <div className="text-[11px] text-ink-3">Settings, agents and workspaces can only be changed on the desktop.</div>
              </div>
              <div className="flex gap-2">
                <Button tone="primary" disabled={!caps.observe} onClick={() => void resolve(requestId, 'approve')}>
                  Codes match, pair
                </Button>
                <Button tone="danger" onClick={() => void resolve(requestId, 'reject')}>
                  Reject
                </Button>
              </div>
            </div>
          ))}
        </section>

        <section className="space-y-2">
          <Legend>Paired devices</Legend>
          {list.length === 0 && <Empty>No phones paired yet. Show a pairing code above and scan it from the Null app.</Empty>}
          {list.map(([id, d]) => (
            <div key={id} className={cx('well rounded-[7px] p-3', d.revoked && 'opacity-45')}>
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-2 text-[13px] text-ink">
                  <span className={cx('led', (d.revoked || !d.online) && 'led-off')} style={{ color: '#7CF2B4' }} />
                  {d.name}
                  <span className="text-ink-3">{d.platform}</span>
                </span>
                {d.revoked ? (
                  <span className="text-[11.5px] text-ink-3">Revoked</span>
                ) : (
                  <Button tone="danger" className="!h-7" onClick={() => void revoke(id, d.name)}>
                    Revoke
                  </Button>
                )}
              </div>
              <div className="mt-1.5 pl-[17px] text-[11.5px] text-ink-3">
                {d.caps.map(human).join(', ')}. Key <span className="num">{d.fingerprint}</span>
                {d.online ? '. Online now' : d.lastSeenAt ? `. Seen ${fmtDuration(Math.max(0, now - Date.parse(d.lastSeenAt)))} ago` : ''}
              </div>
            </div>
          ))}
        </section>

        {msg && <div className="text-[12px] text-ink-2">{msg}</div>}
      </div>
    </Panel>
  );
}
