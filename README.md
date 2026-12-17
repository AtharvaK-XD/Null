# Null

A local control room for AI coding agents. Null runs the official CLIs you are already signed in to (Claude Code, Gemini CLI), shows every agent, sub-agent, prompt, tool call and token in a photoreal 3D vault, and lets you build your own agents and multi-agent missions.

![Vault overview](docs/screenshots/vault-overview.png)

> Status: desktop app and core engine work end to end. The mobile app and the encrypted relay are not built yet. See [docs/PROGRESS.md](docs/PROGRESS.md).

## What works today

- **Core engine** (`packages/core`): spawns `claude -p --output-format stream-json` and `gemini -p --output-format stream-json`, parses their streams into one event log, tracks tokens/context/throughput/cost per run, and enforces a policy engine with human approvals. Antigravity is detected and opened as an IDE (it has no headless mode).
- **Agents and sub-agents**: versioned agent definitions with model, system prompt, tools, permission mode, path scope, budgets and a sub-agent roster. Agents delegate to each other through Null's MCP `delegate` tool. Claude Code's native sub-agents also show up as child runs.
- **Missions**: a planner turns a goal into a task DAG; tasks run in parallel git worktrees; each is reviewed by the other provider; results merge into a local `null/mission/<id>` branch, tests run, and you get a factual report. Null never pushes.
- **Desktop app** (`apps/desktop`): Electron with the core in a utility process, the 3D vault, run inspector (prompt parts, timeline, argv, usage), Forge (agent editor), missions, ledger, provider health, approval tray and a launcher (⌘K).
- **Simulator**: eight scenarios (sub-agent storms, rate limits, approval floods, missions...) so you can see everything without spending tokens. Simulated tokens are labelled and kept out of the real ledger.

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

Headless core only:

```bash
pnpm --filter @null/core dev:headless -- --sim --scenario full-house --auto-approve
```

Tests and typecheck:

```bash
pnpm -r --filter "./packages/*" test
```

```bash
pnpm -r typecheck
```

## Using your subscriptions

Sign in to each CLI once in a terminal (`claude`, `gemini`). Null runs those CLIs as child processes and **never reads their credential files or tokens**. Your plan's limits still apply; Null shows usage per provider window but cannot raise a limit.

## Layout

| Path | What |
| --- | --- |
| `packages/protocol` | Event and command schemas (zod), status colours, formatting |
| `packages/state` | Event-sourced reducer shared by every UI |
| `packages/core` | Run manager, provider adapters, policy, approvals, missions, MCP server, SQLite store |
| `packages/scene` | The React Three Fiber vault |
| `apps/desktop` | Electron app |
| `docs/` | Master prompt, progress, decisions, security |
