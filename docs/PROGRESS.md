# Progress against the master prompt

Updated 2026-12-17. Status words: **done** (built and verified), **partial** (works, with listed gaps), **not started**.

## Verified

- `packages/protocol` — 9 tests pass.
- `packages/state` — 5 tests pass.
- `packages/crypto` — 7 tests pass (sign/verify, session keys, sealed frames, tamper and wrong-key rejection, offers, SAS).
- `packages/relay` — 4 tests pass against a real `null-relay` WebSocket server (room isolation, ciphertext only, join validation, room limits, connection events that never include room ids).
- `packages/core` — 51 tests pass (parsers, 25+ policy cases, direct runs, approvals, delegation storms, budgets, a real git mission with worktrees/merge/tests, IPC auth, crash recovery, and relay: pairing with SAS, state mirroring, signed commands, forged/replayed commands, capability limits, the biometric rule, revoke, restart, one run through a real relay socket, and the built-in relay: pairing through it, a taken port, binding only to the chosen address).
- `supabase/tests/run.sh` — the relay migration applied to Postgres 16 with stubbed `auth`/`realtime` schemas; 15 RLS checks pass (strangers cannot claim, join or read; unpaired phones only reach the pairing channel; revoke removes access).
- All eight workspace packages typecheck under `strict` + `noUncheckedIndexedAccess`.
- Headless core ran every simulator scenario; `full-house` with approvals, delegation, rate limits and queueing.
- Browser renderer against the headless core, screenshotted in Playwright (software WebGL): overview, run inspector, ledger + board.
- **Real Electron build** under Xvfb: core in a utilityProcess, MessagePort connected, `node:sqlite` working, vault rendered (`docs/screenshots/electron-idle.png`).
- **Packaged Linux app** (`electron-builder --dir`): boots from its asar with no `node_modules`, core online.
- **Desktop ↔ phone, live**: desktop Devices screen + headless core + `null-relay` + a scripted phone: QR code, matching 6-digit codes on both sides, approval, live state (`docs/screenshots/devices-*.png`).
- **Built-in relay ("This PC")**: in the renderer against a headless core, turned on from Devices, a scripted phone paired through it (codes matched), and a connection from another address showed up as "last outside connection". The phone web build shows "Connecting… / Can't reach the relay / Connected to the relay" while pairing; a rejection from the desktop reaches it.
- **Mobile web export** (`expo export --platform web`) paired with a real core over a real relay in a phone-sized Playwright browser; the vault, runs, run detail, inbox, launch and ledger all render live data, and a deny sent from the phone resolved the approval in the core (`docs/screenshots/mobile-*.png`).

Not verified here: real Claude Code / Gemini CLI runs (no signed-in CLI in the build environment), native iOS/Android builds (Xcode/Android SDK not available; only the web export was run), the Supabase transport against a live project (`*.supabase.co` is unreachable from the build network), GPU frame rates, macOS/Windows packaging (configured in CI, not run here).

## By section

| § | Area | Status | Notes |
| --- | --- | --- | --- |
| 5–6 | Protocol, events, status vocabulary | done | |
| 7 | Event-sourced state + reducer | done | Idempotent by seq; gap → resync |
| 8–10 | Provider adapters (Claude Code, Gemini CLI, Antigravity, sim) | partial | Parsers tested on synthetic fixtures, not live CLI output |
| 11 | Agents, versions, templates | done | Template prompts shorter than planned |
| 12 | Sub-agents (Null delegate + native Claude) | done | Depth/fan-out/budget limits enforced |
| 13 | Missions (plan, DAG, worktrees, review, merge, report) | done | |
| 14 | Null MCP server | done | |
| 15–17 | Relay, pairing, E2E crypto, command signing | done | Self-hosted `null-relay` verified live; Supabase transport and RLS migration verified on local Postgres, not against a live project. No forward secrecy yet (see SECURITY) |
| 18 | Mission plan schema/validation | done | |
| 19 | Policy + approvals | done | Sensitive in-scope files not special-cased (see SECURITY) |
| 20–21 | Usage, cost, quota windows | partial | Quota limits are estimates unless you set them |
| 22 | Store | done | `node:sqlite`, WAL, snapshots every 2000 events |
| 24 | Desktop shell | partial | Window, tray, shortcut, CSP, core host, crash restart, electron-builder (dmg/zip, nsis, AppImage/deb). Not done: auto-update, code signing/notarisation, OS notifications |
| 25 | Mobile (Expo) | partial | Expo SDK 58: pairing (QR/paste + SAS), keys in Keychain/Keystore, 3D vault via a DOM component, runs, run detail with message/interrupt/cancel, inbox with biometric high-risk approvals, launch runs/missions, ledger, settings. Not done: push notifications, offline cache, native build verification |
| 26 | 3D vault | partial | Chamber, core, bays, pods, sub-pods, tethers, tanks, board, gauges, armory, dust, camera shots, post FX, quality tiers. Not done: mission table, fabricator animation, schematic 2D view, per-agent shell finishes |
| 27 | 2D screens | partial | Vault, Runs, Forge, Missions, Ledger, Devices, Health, Inspector, Approvals, Launcher. Not done: plan editing before approval, diff viewer, memory browser |
| 28 | Performance tiers | partial | Tiers + PerformanceMonitor fallback; no measured budgets yet |
| 30 | Audio | done | Synthesised, off by default |
| 31 | Accessibility | partial | Keyboard nav, reduced motion, alertdialog for approvals; no screen-reader pass |
| 33–35 | CI, packaging, docs | done | GitHub Actions: typecheck, tests, SQL/RLS tests, desktop bundle, mobile web export; unsigned installers on push for Linux/macOS/Windows |

## Next, in order

1. Run Claude Code and Gemini CLI for real on your machine; capture their stream-json into fixtures and fix parser gaps.
2. Build the phone app natively (`npx expo run:ios` / `run:android`) and test pairing, the camera scanner, Face ID and the DOM-component vault on a device.
3. Apply `supabase/migrations` to a Supabase project, enable anonymous sign-in, and pair through it.
4. Forward secrecy for relay sessions (ephemeral X25519 per connection) and push notifications for approvals.
5. Diff viewer and plan editing in Missions; memory browser; mission table and schematic view in the scene.
6. Code signing, notarisation and auto-update.
