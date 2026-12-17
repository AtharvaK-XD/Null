# Decisions and deviations from the master prompt

Each entry: what the plan said, what was built, and why.

| # | Plan | Built | Why |
| --- | --- | --- | --- |
| 1 | drizzle-orm migrations on better-sqlite3 | Plain SQL migrations on Node's built-in `node:sqlite`, behind a small better-sqlite3-shaped facade (`packages/core/src/store/db.ts`) | No native module: nothing to rebuild for Electron's ABI, no prebuild downloads. Verified inside Electron 45 (Node 24). `node:sqlite` still prints an experimental warning on Node 22. |
| 2 | `packages/sim` package | Simulator adapter lives in `packages/core/src/providers/sim` | It implements the same adapter interface as the real providers and shares their helpers; a separate package added nothing. |
| 3 | Delegated child runs get their own worktree | Children share the parent's working directory, confined by the policy engine's path scope | Mission tasks already get worktrees; per-delegation worktrees multiplied disk and merge work for little gain. Revisit if parallel children conflict in practice. |
| 4 | All runs go through the queue | Delegations bypass the global queue | A parent waiting for a queued child that waits for the parent's slot is a deadlock. Budgets still apply to the subtree. |
| 5 | Every command is signed | Local transports (Electron MessagePort, loopback WS bridge) are trusted after the port handoff or token auth; signatures are for remote devices | The MessagePort only exists between main, the core and the window main created. Remote (relay) commands will be Ed25519-signed per device. |
| 6 | HDRI environment from Poly Haven | Procedural Lightformer environment and canvas-generated textures | The build network cannot reach texture CDNs; procedural assets also keep the app small and offline. |
| 7 | Troika/drei `Text` for 3D labels | Canvas textures for nameplates, board and gauges | drei `Text` fetches a font from a CDN at runtime, which the CSP blocks and offline use breaks. Canvas labels redraw at 4 Hz, not per frame. |
| 8 | Dev renderer only inside Electron | Also a browser mode via `null-core --ws` (loopback, token in URL fragment, origin check) | Lets the renderer be developed and screenshot-tested in Playwright without a GPU-backed Electron. Not used in production builds. |
| 9 | RectAreaLight behind the board | Point light | RectAreaLight needs `RectAreaLightUniformsLib` initialisation and costs more; the visual difference is small. |
| 10 | Template system prompts of 200–600 words | Shorter (60–150 words) | Written for correctness first; expand when tuning on real runs. |
| 11 | Seed context windows and Gemini model ids | Seeded from public docs at build time, **unverified** against the live CLIs here | No signed-in CLI in the build environment. The registry updates from what the CLI reports (`init` events) at runtime. |
| 12 | Mobile app and relay in the same phase | Not built yet | See PROGRESS. The protocol, reducer and command capabilities are already shared and transport-agnostic. |
