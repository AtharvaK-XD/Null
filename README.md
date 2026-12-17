# Null

A local control room for AI coding agents. Null runs the official CLIs you are already signed in to (Claude Code, Gemini CLI), shows every agent, sub-agent, prompt, tool call and token in a photoreal 3D vault, and lets you build your own agents and multi-agent missions.

![Vault overview](docs/screenshots/vault-overview.png)

<p><img src="docs/screenshots/mobile-vault.png" width="240" alt="Phone: vault"> <img src="docs/screenshots/mobile-inbox.png" width="240" alt="Phone: approvals"> <img src="docs/screenshots/mobile-run.png" width="240" alt="Phone: run"></p>

> Status: core engine, desktop app, end-to-end encrypted relay and the Expo phone app work. Live CLI runs and native phone builds are not yet verified. See [docs/PROGRESS.md](docs/PROGRESS.md).

## What works today

- **Core engine** (`packages/core`): spawns `claude -p --output-format stream-json` and `gemini -p --output-format stream-json`, parses their streams into one event log, tracks tokens/context/throughput/cost per run, and enforces a policy engine with human approvals. Antigravity is detected and opened as an IDE (it has no headless mode).
- **Agents and sub-agents**: versioned agent definitions with model, system prompt, tools, permission mode, path scope, budgets and a sub-agent roster. Agents delegate to each other through Null's MCP `delegate` tool. Claude Code's native sub-agents also show up as child runs.
- **Missions**: a planner turns a goal into a task DAG; tasks run in parallel git worktrees; each is reviewed by the other provider; results merge into a local `null/mission/<id>` branch, tests run, and you get a factual report. Null never pushes.
- **Desktop app** (`apps/desktop`): Electron with the core in a utility process, the 3D vault, run inspector (prompt parts, timeline, argv, usage), Forge (agent editor), missions, ledger, provider health, approval tray and a launcher (⌘K).
- **Phone app** (`apps/mobile`, Expo): pair with a QR code and a 6-digit check, then watch the same 3D vault, follow runs and their sub-agents, message, interrupt or cancel agents, launch runs and missions, read the ledger, and answer approvals (Face ID for high-risk ones).
- **Relay** (`packages/relay`, `packages/crypto`): end-to-end encrypted. Self-host the tiny `null-relay` server or use Supabase Realtime with the migration in `supabase/`.
- **Simulator**: eight scenarios (sub-agent storms, rate limits, approval floods, missions...) so you can see everything without spending tokens. Simulated tokens are labelled and kept out of the real ledger.

## Download

Prebuilt builds are on the [Releases page](https://github.com/AtharvaK-XD/null/releases): `Null-<version>-android.apk` for the phone (sideload; signed with a debug key), and unsigned desktop installers (`.exe`, `.dmg`, `.AppImage`, `.deb`). Run the Release workflow from the Actions tab (or push a `v*` tag) to build and publish a new one (`.github/workflows/release.yml`).

### Pair your phone

1. On the desktop open **Devices**, keep the relay on **This PC**, and pick an address. Choose the Tailscale one if your phone has Tailscale (works from anywhere); otherwise your Wi-Fi address (the phone must be on the same Wi-Fi). Press **Turn on**, and allow Null through the Windows firewall when asked.
2. Press **Show code** and scan it with the Null app on the phone.
3. The phone says **Connected to the relay** and shows a 6-digit code; the desktop shows the same code. Approve only if they match.

If the phone stays on "Connecting to the relay", it cannot reach the PC: check the network (guest Wi-Fi and some hotspots block devices from seeing each other) and the firewall. The Devices screen shows the last outside device that reached the relay, so you can tell which side is failing.

The built-in relay listens only on the address you picked. Plain `ws://` is allowed only on private addresses (LAN and Tailscale); everything through the relay is end-to-end encrypted either way. For a relay on the internet, run `null-relay` behind TLS (`wss://`) or use Supabase.

## Run it

Requires Node 22+ and pnpm 10.

```bash
pnpm install
```

Desktop app with real providers:

```bash
pnpm dev:desktop
```

Desktop app on the simulator:

```bash
pnpm dev:sim
```

Renderer in a browser against a headless core running the `full-house` scenario (prints the URL with a one-time token):

```bash
pnpm dev:web
```

Self-hosted relay for your phone (put it behind TLS, e.g. Caddy or a Cloudflare tunnel, and use the `wss://` address in Devices):

```bash
pnpm --filter @null/relay start -- --port 7800
```

Phone app (Expo Go or a dev build):

```bash
pnpm --filter @null/mobile start
```

Then on the desktop open Devices, turn on the relay, press Show code, and scan it from the phone.

Supabase relay instead: apply `supabase/migrations/*.sql` to your project, enable anonymous sign-ins, and paste the project URL and anon key into Devices. Check the migration locally with `supabase/tests/run.sh` (needs Postgres).

Installers (written to `apps/desktop/release/`):

```bash
pnpm --filter @null/desktop dist
```

Headless core only:

```bash
pnpm --filter @null/core dev:headless -- --sim --scenario full-house --auto-approve
```

Tests and typecheck:

```bash
pnpm test
```

```bash
pnpm typecheck
```

## Using your subscriptions

Sign in to each CLI once in a terminal (`claude`, `gemini`). Null runs those CLIs as child processes and **never reads their credential files or tokens**. Your plan's limits still apply; Null shows usage per provider window but cannot raise a limit.

## Layout

| Path | What |
| --- | --- |
| `packages/protocol` | Event and command schemas (zod), status colours, formatting |
| `packages/state` | Event-sourced reducer shared by every UI |
| `packages/core` | Run manager, provider adapters, policy, approvals, missions, MCP server, SQLite store |
| `packages/scene` | The React Three Fiber vault (desktop, and the phone via a DOM component) |
| `packages/crypto` | Keys, sealed frames, pairing offers, SAS codes |
| `packages/relay` | Relay transports (`null-relay`, Supabase), the phone-side client, the relay server |
| `apps/desktop` | Electron app |
| `apps/mobile` | Expo phone app |
| `supabase/` | Relay migration (RLS) and its Postgres tests |
| `docs/` | Master prompt, progress, decisions, security |
