# Null security model

Null runs agents that can edit files and run commands on your machine. These are the rules it enforces.

## Credentials

- Null never reads, copies or forwards vendor credentials (`~/.claude`, `~/.gemini`, keychains, OAuth tokens). It only spawns the official CLIs, which authenticate themselves.
- Child processes get an allowlisted environment (`childEnv` in `packages/core/src/providers/process.ts`), not Null's full environment.
- Secrets that look like API keys or tokens are redacted from argv, previews and stored text (`redact` in `packages/core/src/util.ts`).

## What agents may do

- Every write, edit and shell call from an agent goes through the policy engine (`packages/core/src/policy/policy.ts`): deny list → path scope (resolved with `realpath`, so symlinks cannot escape) → permission mode → allow list → remembered rules → ask a human.
- Shell commands matching the high-risk list (`curl`, `wget`, `ssh`, `scp`, `rm -r…`, `chmod`, `chown`, `sudo`, package installs, `git push`, `docker`, `mkfs`, `dd if=`) always ask: an allow list or a remembered "allow" never auto-approves them. Writes outside the path scope are denied outright.
- Known gap: writes *inside* the scope to sensitive files (`.env`, `.git/`, CI config) are treated as ordinary edits (medium risk). Use `ask` mode for agents you do not fully trust.
- An approval that is not answered times out as **deny**.
- Null never pushes to a remote. Missions merge into a local `null/mission/<id>` branch and only delete branches under `null/`.

## Local transports

- MCP relay socket: Unix socket with `0600` permissions; each run gets a 32-byte token compared with `timingSafeEqual`.
- Desktop: the renderer is sandboxed, has no Node integration and gets a single MessagePort to the core. Main sets a strict CSP, denies all web permission requests, blocks navigation and opens external links only in the system browser.
- Dev WebSocket bridge (`null-core --ws`): binds `127.0.0.1` only, requires the token as the first message (3 s timeout), rejects non-loopback browser origins, caps messages at 1 MiB. Do not use it on shared machines.

## Prompt injection

Agents read repository content, web pages and tool output that may contain instructions. Null's defence is structural: whatever an agent is persuaded to try, the policy engine and approvals decide what actually runs. Keep risky agents in `ask` or `read_only` mode, and read approval previews before allowing.

## Not built yet

The relay (Supabase Realtime), device pairing, end-to-end encryption and per-device command signing are designed in the master prompt (§15–§17) but not implemented. Until they are, Null has no remote access surface.
