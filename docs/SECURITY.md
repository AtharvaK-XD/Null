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

## Phones and the relay

- **End-to-end encryption.** Each install has an Ed25519 signing key and an X25519 key. Per-direction session keys come from X25519 + HKDF-SHA256; frames are sealed with XChaCha20-Poly1305, and the routing header (`kind`, `from`, `to`, timestamp) is authenticated as associated data. The relay, self-hosted or Supabase, sees room ids, device ids, frame kinds, sizes and timing, never content.
- **Pairing.** The desktop shows a QR code holding its public keys, the relay address and a single-use 32-byte secret that expires after 5 minutes. The phone's request is sealed with that secret. Both screens then show a 6-digit code derived from the secret and the phone's keys; approve only if they match. A pairing secret is discarded once a phone is approved.
- **Commands.** Every remote command is an Ed25519-signed envelope. The core rejects bad signatures, timestamps more than 120 s off, and ids it has already seen (persisted in `command_log`), so captured commands cannot be replayed.
- **Capabilities.** A phone can hold at most `observe`, `operate` and `approve`. Settings, agents, workspaces, policies and the relay itself (`configure`, `admin`) can only be changed on the desktop. "Always allow for this agent" cannot be set from a phone.
- **High-risk approvals** from a phone require a fresh Face ID / Touch ID / fingerprint check. The web preview cannot do this, so it refuses them. This is an attestation by the phone app, not something the desktop can prove: someone who extracted a device's keys could claim it. Revoke lost devices under Devices.
- **Revoke** removes the device locally, tells it to disconnect, and (on Supabase) removes its channel access.
- **Key storage.** The core's keys are in `identity.json` (mode `0600`) in its data directory; its Supabase session is in `supabase-session.json` (`0600`). Phones keep keys in the Keychain/Keystore (`WHEN_UNLOCKED_THIS_DEVICE_ONLY`). The web preview falls back to `localStorage`: don't pair a real desktop from a shared browser.
- **Supabase.** Apps use only the anon/publishable key; the desktop refuses a `service_role` key. RLS allows a vault's channel only to its owner and approved members. The pairing channel is open to any signed-in user who knows the room id, which only travels inside the QR code, and every frame on it is sealed with the pairing secret.
- **Transport.** Phones refuse plain `ws://` relays on public addresses (they accept `ws://` only for loopback, RFC 1918 LAN ranges and Tailscale's 100.64.0.0/10); put `null-relay` behind TLS (`wss://`). The relay limits message size, peers per room and frames per connection.
- **Built-in relay.** When the desktop hosts the relay ("This PC"), it listens only on the address picked in Devices (for example the Tailscale interface), not on every adapter, and logs connecting IPs, never room ids or frames. Anyone who can reach that address and port can connect, but without a room id (128 random bits, only in the pairing QR) and the session keys they cannot join your rooms usefully or read anything.

Known gaps:

- **No forward secrecy.** Session keys derive from long-term keys, so someone who records relay traffic and later steals the desktop's `identity.json` (or a phone's keys) can decrypt that recording. Ephemeral per-connection keys are planned.
- The relay can see when you are active and roughly how much is happening.
