# Progress against the master prompt

Updated 2026-12-17. Status words: **done** (built and verified), **partial** (works, with listed gaps), **not started**.

## Verified

- `packages/protocol` — 9 tests pass.
- `packages/state` — 5 tests pass.
- `packages/core` — 43 tests pass (parsers, 25+ policy cases, direct runs, approvals, delegation storms, budgets, a real git mission with worktrees/merge/tests, IPC auth, crash recovery). One unrelated test failed once under load and did not reproduce in 12 reruns; treat it as a possible timing flake.
- All five packages typecheck under `strict` + `noUncheckedIndexedAccess`.
- Headless core ran every simulator scenario; `full-house` with approvals, delegation, rate limits and queueing.
- Browser renderer against the headless core, screenshotted in Playwright (software WebGL): overview, run inspector, ledger + board.
- **Real Electron build** under Xvfb: core in a utilityProcess, MessagePort connected, `node:sqlite` working, vault rendered (`docs/screenshots/electron-idle.png`).

Not verified here: real Claude Code / Gemini CLI runs (no signed-in CLI in the build environment), GPU frame rates, macOS/Windows packaging.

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
| 15–17 | Relay, pairing, E2E crypto, command signing | not started | |
| 18 | Mission plan schema/validation | done | |
| 19 | Policy + approvals | done | Sensitive in-scope files not special-cased (see SECURITY) |
| 20–21 | Usage, cost, quota windows | partial | Quota limits are estimates unless you set them |
| 22 | Store | done | `node:sqlite`, WAL, snapshots every 2000 events |
| 24 | Desktop shell | partial | Window, tray, shortcut, CSP, core host, crash restart. Not done: auto-update, code signing, installers, OS notifications |
| 25 | Mobile (Expo) | not started | |
| 26 | 3D vault | partial | Chamber, core, bays, pods, sub-pods, tethers, tanks, board, gauges, armory, dust, camera shots, post FX, quality tiers. Not done: mission table, fabricator animation, schematic 2D view, per-agent shell finishes |
| 27 | 2D screens | partial | Vault, Runs, Forge, Missions, Ledger, Health, Inspector, Approvals, Launcher. Not done: plan editing before approval, diff viewer, memory browser, device list |
| 28 | Performance tiers | partial | Tiers + PerformanceMonitor fallback; no measured budgets yet |
| 30 | Audio | done | Synthesised, off by default |
| 31 | Accessibility | partial | Keyboard nav, reduced motion, alertdialog for approvals; no screen-reader pass |
| 33–35 | CI, packaging, docs | partial | README, PROGRESS, DECISIONS, SECURITY written; no CI workflow yet |

## Next, in order

1. Run Claude Code and Gemini CLI for real on your machine; capture their stream-json into fixtures and fix parser gaps.
2. `packages/crypto` (libsodium: X25519 box + Ed25519 signatures) and Supabase migrations with RLS for the relay.
3. Pairing flow (QR on desktop) and `apps/mobile` (Expo) reusing `@null/state` and the scene in a DOM component.
4. Diff viewer and plan editing in Missions.
5. CI (typecheck + tests + Electron build) and packaging.
