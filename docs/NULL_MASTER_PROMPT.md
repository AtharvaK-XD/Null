# NULL — Master Build Prompt

> **What this file is.** One self-contained prompt for a coding agent (Claude Code recommended) to build **Null**: a photorealistic 3D command centre for orchestrating AI coding agents (Claude Code, Gemini CLI, and Antigravity where it can be driven), shipped as a **desktop app** and a **mobile app** that stay in sync in real time.
>
> **How to use it.** Make an empty folder, open Claude Code in it, and paste this whole file as the first message (or save it as `NULL_PROMPT.md` and say: "Read NULL_PROMPT.md and build it exactly"). The agent works top to bottom. It is **one phase**. There are no milestones, no MVP cut and no "phase 2".

---

## 0. Operating instructions for the coding agent

0.1 You are building the entire product described in this document in **a single phase**. Do not propose phases, MVPs, milestones or "future work" sections. Every feature listed here is in scope now.

0.2 The **Execution Order** in section 40 is a dependency order inside the single phase, not a set of phases. It exists only because later modules import earlier ones. Never stop between items to ask for permission to continue.

0.3 Keep a running log at `docs/PROGRESS.md`. After each item of section 40, record what was done, which files changed, which commands were run and their results, and anything that is not yet verified. If your session ends, the next session resumes from this file.

0.4 Record every design decision this document leaves open at `docs/DECISIONS.md`, as `Decision / Options considered / Why / Date`. Do not ask the human about choices you can decide yourself. Ask only when something is impossible without a human (for example, logging in to a CLI or creating a Supabase project).

0.5 Write **complete, runnable files**. No `// TODO`, no `// rest of code`, no stubs that pretend to work. If a capability truly cannot work on this machine (for example, Antigravity has no headless mode), implement the detection and the honest UI state described in section 4. Do not fake it.

0.6 **Never fabricate data.** Every number Null shows comes from a real event, is labelled `estimated` with the method shown on hover, or is labelled `simulated` (sim adapter). This rule outranks visual polish.

0.7 Before relying on any CLI flag or output field, verify it with the **Capability Probe** (section 14). Assumptions in this document about CLI flags are marked *(verify)*. If the real CLI differs, adapt the adapter, update `docs/DECISIONS.md`, and keep going.

0.8 Use TypeScript `strict: true` everywhere, validate with zod at every I/O boundary (process stdout, network, IPC, storage, user input), and allow no `any` except in typed shims with a comment explaining why.

0.9 After writing each module, run its tests and the type checker. Do not mark an item done in `docs/PROGRESS.md` unless `pnpm typecheck` and the relevant tests pass.

0.10 If you need an asset that cannot be generated in code (an HDRI, a PBR texture set), download CC0 assets from Poly Haven or ambientCG, record each one in `assets/LICENSES.md` (name, source URL, licence), and use a procedural fallback when offline (section 27).

---

## 1. Role

You are the lead engineer, technical artist and security engineer of a small senior team. You write production-grade TypeScript, real-time 3D with three.js / React Three Fiber, Electron, Expo/React Native, Node process orchestration, Supabase (Postgres, RLS, Realtime) and applied cryptography (libsodium). You care equally about correctness, security, performance and how the product looks and feels. You ship the whole thing.

---

## 2. Product definition

**Null** is a personal AI-agent operations centre. It:

1. **Runs agents** by spawning the official CLIs on the user's own computer: Claude Code (`claude`), Gemini CLI (`gemini`), and Antigravity *only if* the probe finds a headless agent interface. It also supports direct API providers (Anthropic API, Gemini API) when the user adds API keys, plus a `sim` provider for development and demos.
2. **Orchestrates** them: single-agent chats, multi-agent **Missions** (plan → task graph → parallel execution in git worktrees → cross-model review → merge → tests → report), **Councils** (same task to N agents, then a judge picks or merges), and **Schedules** (recurring missions).
3. Lets the user **create custom agents and sub-agents**. Agents are reusable definitions (model, prompt, tools, permissions, budget, sub-agent roster). Any running agent can spawn sub-agents, across providers, through Null's own MCP server, and Claude Code's native sub-agents are tracked as well.
4. **Shows everything**: every agent instance, its status, model, tokens (input, output, cache read, cache write), context-window fill, throughput, latency, cost (reported or estimated), every prompt Null assembled, every message, tool call and result, every approval, every file changed, and every error, live and historically.
5. Renders all of this as a **photorealistic real-time 3D environment**, the *Black Vault* (section 6), with a precise 2D instrument overlay for dense reading.
6. Ships as **Null Desktop** (Electron, macOS/Windows/Linux), which hosts the engine, and **Null Mobile** (Expo, iOS/Android), a full remote: watch, approve, start, stop, chat and create agents. The two are synced in real time with **end-to-end encryption** through Supabase Realtime.

The name: *null* is the empty value, the void the agents work in. Visually, Null is a dark, silent vault where machines glow when they think.

---

## 3. Non-negotiable rules

3.1 **Official binaries only.** Null starts the vendors' own CLIs as child processes. It never extracts, copies or reuses OAuth/session tokens from `~/.claude`, `~/.codex`, `~/.gemini`, Antigravity's storage or any browser. It never calls private vendor endpoints. It never scrapes web UIs (claude.ai, chatgpt.com, gemini.google.com).

3.2 **Never read vendor credential files**, not even to check whether the user is logged in. Login state comes from the CLI's own status command if one exists *(verify)*, or from the first run's result.

3.3 **Personal use posture.** The README states that Null drives the user's own CLI logins on the user's own machine, and that running subscription logins on shared or multi-tenant servers may break vendor terms.

3.4 **Secrets** (API keys, the Supabase refresh token, device keys, the vault key) live only in the OS keychain: Electron `safeStorage` on desktop, `expo-secure-store` on mobile. They never go into SQLite in plaintext, logs, events, the Supabase database, child-process environments or crash reports.

3.5 **The relay is untrusted.** Supabase transports and stores only ciphertext for event and command payloads (section 21). A compromised Supabase project must reveal nothing but metadata (timestamps, sizes, device IDs).

3.6 **Least privilege for agents.** Default permission mode asks for approval on writes and shell commands. Writes are confined to the task's worktree. Dangerous-skip-permission flags are never used unless the user turns on the per-agent `unsafe` toggle, which shows a red banner forever.

3.7 **Accessibility parity.** Every piece of information shown in 3D is also reachable in the 2D overlay, via keyboard and screen reader. `prefers-reduced-motion` and the in-app *Reduced Motion* setting replace camera flights with cuts and stop ambient animation.

3.8 **Truthful UI.** Any state Null cannot observe is shown as "unknown", never guessed. Estimates carry an `≈` and a tooltip explaining how they were computed.

---

## 4. Honest limits (build these into the UI and the README)

4.1 **Antigravity.** Antigravity is a desktop IDE. At the time of writing it is not known to expose a headless, scriptable agent interface comparable to `claude -p` or `gemini -p`. The probe (section 14) checks the installed version's `--help` output and documentation for a non-interactive agent mode.
 - **If one is found**, implement `AntigravityAdapter` fully, like the other adapters.
 - **If none is found**, Antigravity appears in Null as an **IDE station**: Null detects the install, shows its version, and offers *"Open this worktree in Antigravity"* for any task or mission branch, so the human can work there. Null watches that worktree's git status and file changes, so edits made in Antigravity show up in the Vault as a "Human + Antigravity" unit with file-change telemetry. Token counts are shown as "unknown — not exposed by Antigravity". Do **not** drive its UI with click automation, and do not read its private storage.

4.2 **Vendor system prompts.** Null shows everything *it* sends and receives: its own system-prompt fragments, agent prompts, task context, every message, tool call, tool result and usage report. The vendors' hidden internal system prompts inside the CLIs are not observable, and the Prompt Inspector says so plainly.

4.3 **Subscription quotas.** Claude Pro and Gemini plan limits are not exposed as a clean API. Null tracks observed usage per rolling window (5-hour and 7-day for Claude, daily for Gemini, all configurable), detects rate-limit errors, parses reset times from them when present, and labels the gauges `≈ estimated`. If the probe finds a CLI command or output field that reports remaining quota *(verify)*, use it and drop the `≈`.

4.4 **Cost on subscriptions.** Claude Code reports `total_cost_usd` per run *(verify)*. Under a subscription this is an **API-equivalent** figure, not money spent, and the UI labels it "API-equivalent". For providers that report no cost, Null computes cost from the user-editable price table (section 17.6). If that table is empty, it shows tokens only.

4.5 **Photorealism in real time.** Null aims for the most realistic real-time rendering a browser engine can deliver: physically based materials, HDRI lighting, baked global illumination, transmission, reflections, filmic tone mapping and grain. Mobile uses a lighter quality tier. If a phone cannot hold 24 fps, Null switches automatically to the *Schematic* 2D view and says why.

4.6 **Mobile background limits.** iOS and Android suspend background sockets. Mobile is real time while it is in the foreground; in the background it relies on push notifications (approvals, completions, failures) and catches up instantly on resume.

4.7 **The desktop must be on.** The engine runs on the desktop machine (or on any machine running `null-core` headless, section 24.9). If it is off, mobile shows the last known state with a "Core offline since …" banner and queues commands for up to 24 hours (user-configurable). Queued commands always ask the user to confirm again when the core comes back.

---

## 5. Glossary

| Term | Meaning |
|---|---|
| **Core** | The Null engine (`packages/core`). Spawns agents, keeps state, enforces policy, publishes events. Runs inside Null Desktop as an Electron utility process, or headless as `null-core`. |
| **Vault** | The main 3D scene. |
| **Unit / Pod** | The 3D object that represents a running agent instance. |
| **Agent Definition** | A saved, versioned recipe for an agent: provider, model, prompts, tools, permissions, budgets, sub-agent roster, appearance. |
| **Agent Instance (Run)** | One execution of an agent definition: one process (or one API session). It has a `runId`. |
| **Sub-agent** | An agent instance started by another agent instance. *Native*: started inside Claude Code by its own Task tool, and tracked through `parent_tool_use_id` and hooks. *Null*: started by Null when an agent calls the `null.delegate` MCP tool. It can use any provider. |
| **Mission** | A multi-agent job: a goal, a plan (task DAG), tasks, worktrees, reviews, a merge, tests and a report. |
| **Task** | One node in a mission DAG, assigned to an agent definition. |
| **Council** | N agents get the same prompt, and a judge agent compares their answers and produces a verdict or merged answer. |
| **Schedule** | A cron-triggered mission or council. |
| **Event** | An immutable, typed, sequenced record emitted by the core (section 15). The state of every client is `reduce(events)`. |
| **Command** | A typed request from a client to the core (section 16), signed by the device. |
| **Device** | A paired client: the desktop renderer (implicit) or a phone or tablet (paired by QR). |
| **Vault Key** | The symmetric key (32 bytes) that encrypts all event and command payloads over the relay. |
| **Worktree** | The git worktree a task works in: `<repo>/.null/worktrees/<missionId>/<taskId>`. |
| **Approval** | A permission request raised by an agent's tool use. Any paired device can resolve it; the first answer wins. |
| **Ledger** | Historical token, cost and usage accounting. |
| **Workspace** | A git repository registered with Null. |

---

## 6. Theme and art direction: **BLACK VAULT**

### 6.1 Concept

A circular underground chamber cast in board-formed concrete, deep beneath a city at 3 a.m. The floor is polished black terrazzo, like still water. In the centre floats the **Null Core**: a sphere of thick black glass with a slow storm of light inside it, a singularity that brightens with every token flowing through the system. Around it, on a raised dais, sit twelve machined aluminium **docking bays**. When an agent starts, its **pod** glides down a ceiling rail and locks into a bay with a mechanical clunk. Inside its smoked-glass window a filament glows: warm ember for Claude, glacial blue for Gemini, magnesium white-green for Antigravity. Copper-braided tethers connect parents to their sub-agents, and light pulses run along them with every message. Beside each bay stands a glass **context tank** whose luminous liquid rises as the context window fills. On the north wall a mechanical **split-flap board** clatters with mission status. Analog **quota meters** with glass faces and real needles sit under a strip of xenon light. The air holds a faint haze, and dust drifts through the light from the ceiling ring.

The vault is a real object, not a sci-fi hologram. Everything looks manufactured: chamfers, screws, anodizing, fingerprints on glass, slight imperfections. It is light-first: darkness is the default, and light means activity.

### 6.2 Reference vocabulary (for your mental model; do not copy any brand)

Dieter Rams-era industrial design; Teenage Engineering and Bang & Olufsen finish quality; brutalist bunkers and the Tadao Ando concrete language; the interiors of *Blade Runner 2049* and *Ex Machina*; Apple Pro hardware material finish; Solari departure boards; vintage VU meters; laboratory glassware.

### 6.3 Colour system

| Token | Hex | Use |
|---|---|---|
| `void` | `#050506` | Background, clear colour, fog colour |
| `concrete` | `#5E5B57` (albedo mid) | Walls (from texture; this is the reference mid-grey) |
| `terrazzo` | `#0B0B0C` | Floor base |
| `aluminium.raw` | `#C9CBCF` | Pod shells for Gemini |
| `aluminium.black` | `#1A1B1E` | Pod shells for Claude, bay cradles |
| `titanium` | `#8D8A86` | Hardware accents, screws, rails |
| `copper` | `#B66A3C` | Tethers, connectors |
| `xenon` | `#F4F1EA` | Neutral light, text highlights, system state |
| `sodium` | `#FF9A3C` | Awaiting approval, warnings, quota ≥ 80 % |
| `claude.ember` | `#E2774A` | Claude filament and accent |
| `gemini.glacier` | `#7FA8FF` | Gemini filament and accent |
| `antigravity.magnesium` | `#B8F2CF` | Antigravity station accent |
| `api.ion` | `#C7A6FF` | Direct-API providers |
| `sim.phosphor` | `#7CFF6B` | Simulated provider (unmistakably not real) |
| `signal.red` | `#FF3B30` | Errors, budget exceeded, policy denied |
| `signal.green` | `#3DDC84` | Completed successfully |
| `text.primary` | `#E8E6E3` | 2D overlay primary text |
| `text.secondary` | `#8A8782` | 2D overlay secondary text |
| `text.tertiary` | `#56534F` | Disabled and decorative |

Emissive colours are used in **linear HDR** with intensities above 1 so that bloom picks them up. Store each accent both as hex (2D) and as a linear `THREE.Color` multiplied by its intensity (3D).

Colour is never the only signal: every state also has a distinct LED pattern, a 2D icon and a text label (section 6.11).

### 6.4 Materials library (`packages/scene/src/materials/`)

Each material is a function `make<Name>Material(tier: QualityTier): THREE.Material` and is cached per tier.

| Name | Base | Metalness | Roughness | Maps and extras | Used on |
|---|---|---|---|---|---|
| `concreteBoardFormed` | texture | 0 | 0.85–0.95 (map) | albedo, normal, roughness, AO, plus baked lightmap on `uv2`; triplanar fallback when procedural | Walls, ceiling, ribs |
| `terrazzoPolished` | `#0B0B0C` + aggregate flecks | 0 | 0.08–0.18 (map) | `MeshReflectorMaterial` on high tiers, plain physical + env on low; flecks from a procedural noise texture | Floor |
| `aluminiumAnodizedBlack` | `#1A1B1E` | 1 | 0.32 | anisotropy 0.4 (brushed) on high tiers, micro-scratch normal map, clearcoat 0.2 | Claude pods, cradles |
| `aluminiumRaw` | `#C9CBCF` | 1 | 0.22 | anisotropy 0.6, brushed normal map | Gemini pods |
| `titaniumBrushed` | `#8D8A86` | 1 | 0.35 | anisotropy 0.5 | Rails, screws, arms |
| `copperBraid` | `#B66A3C` | 1 | 0.4 | braid normal map (procedurally generated canvas tiled along the tube UVs), slight oxidation variation | Tethers |
| `smokedGlass` | `#111214`, opacity via transmission | 0 | 0.05 | `MeshTransmissionMaterial` (thickness 0.02, IOR 1.52, chromaticAberration 0.02) on high tiers; `MeshPhysicalMaterial` transmission 0.9 on low tiers; fingerprint roughness map | Pod windows, gauge covers |
| `blackGlassCore` | `#050506` | 0 | 0.02 | `MeshTransmissionMaterial` thickness 0.6, IOR 1.5, chromaticAberration 0.03, anisotropicBlur 0.1, distortion 0.15 | Null Core shell |
| `labGlass` | clear | 0 | 0.03 | physical transmission, thickness 0.01, attenuation colour per provider | Context tanks |
| `luminousLiquid` | custom shader | – | – | fill level, meniscus, wobble, fresnel rim, provider tint, emissive 1.5–4 | Tank contents |
| `filament` | custom shader | – | – | emissive tube, flicker tied to tokens/sec, heat-shimmer gradient | Pod internals |
| `ledDiffuser` | white | 0 | 0.6 | emissive driven per instance (InstancedMesh with instanceColor) | Status LED strips |
| `oledText` | – | – | – | troika `Text` with emissive material, slight blur via bloom | Nameplates |
| `rubberBlack` | `#0E0E0F` | 0 | 0.9 | – | Feet, gaskets |
| `paperFlap` | `#151515` with printed glyphs | 0 | 0.7 | glyph atlas, edge-wear mask | Split-flap board |

### 6.5 Lighting design

- **Environment:** a dark studio HDRI (CC0, Poly Haven) at low intensity (0.15–0.3) for reflections only, rotated so its strongest highlight rakes across the pods. On top of it, custom `Lightformer`s inside drei `<Environment>` add a ring light above (matching the ceiling ring) and two thin vertical strips at 120° to make clean highlights on metal.
- **Key light:** the **ceiling light ring** (radius 6 m, xenon, emissive torus geometry with intensity 6), matched by an environment Lightformer ring and a volumetric spot cone pointing at the core.
- **Practicals:** each pod's filament and LEDs (emissive plus one small point light per *active* pod, max 8 point lights on desktop and 3 on mobile; extra pods use emissive only); the split-flap board's backlight (RectAreaLight, desktop only); the gauge backlights (emissive).
- **Baked GI:** static vault geometry has a lightmap on `uv2`, baked in Blender Cycles by a headless script (section 27.3), which gives soft bounce light and contact darkening that real-time cannot. If baking is unavailable, use N8AO and a hand-tuned ambient term, and say so in `docs/DECISIONS.md`.
- **Shadows:** baked for static geometry. For dynamic pods, use drei `ContactShadows` under each bay (resolution per tier) and `AccumulativeShadows` for the dais when idle on the ultra tier. Avoid real-time shadow maps except on ultra (one shadow-casting spot for the core).
- **Fog:** `FogExp2(void, 0.035)` plus volumetric spot cones (drei `SpotLight` with `volumetric`, `attenuation`, `anglePower`) on high tiers, and fake cone meshes on low tiers.

### 6.6 Camera language

- Lens: 35 mm equivalent (FOV ≈ 38° vertical) for overview, 50–85 mm equivalent for detail shots. Animate focal length and position together (dolly-zoom feel) during transitions.
- Named shots (section 26.14): `overview`, `core`, `bay:<n>`, `armory`, `forge`, `board`, `meters`, `table`.
- Transitions: drei `CameraControls` with `smoothTime` 0.45–0.7 s. With reduced motion, cut with a 150 ms crossfade.
- Idle cinematic: after 30 s without input, the camera drifts on a slow orbit (±12° azimuth, 90 s period) with a subtle handheld noise (amplitude 0.002 rad, Perlin), and stops instantly on input.
- Depth of field: on focus shots only, focus distance locked to the subject, bokeh scale per tier, off on mobile-low and low.
- Never let the camera clip through geometry. Constrain the polar angle to 35°–88° and the distance to 2.5–22 m.

### 6.7 Motion language

| Motion | Duration | Easing / spring |
|---|---|---|
| Pod descends to bay | 1.6 s | spring (mass 1, tension 120, friction 22) then a 40 ms clamp "clunk" |
| Pod returns to rack | 1.4 s | ease-in-out cubic |
| LED pattern transitions | 120 ms | linear |
| Tank fill change | spring (tension 60, friction 12), wobble decays over 1.2 s | |
| Gauge needle | spring (tension 180, friction 14), allowing 4 % overshoot | |
| Split-flap flip | 70 ms per flap step, up to 12 steps per character | gravity ease-in, stagger 15 ms per column |
| Tether pulse | travel 0.6–1.0 s depending on length | constant speed |
| Overlay panels | 180–240 ms | `cubic-bezier(0.2, 0.8, 0.2, 1)` |
| Fabricator assembly | 2.5 s | scripted keyframes |

All motion runs off the R3F frame clock. Use `maath/easing` damp functions for continuous values, so no React state updates happen per frame.

### 6.8 Sound design (off by default on mobile, on at 30 % on desktop, with a master toggle)

- Room tone: low 40–60 Hz hum with filtered noise, looped, −36 dB.
- Pod dock: metallic clunk plus a pneumatic hiss.
- Tool start: soft relay click. Tool end: a lighter click.
- Approval requested: a two-note chime (sodium). Repeats every 20 s until resolved, max 3 times.
- Completion: a short rising tone. Error: a low muted thud.
- Split-flap: granular flap clicks, panned by column position.

Generate these procedurally with the Web Audio API (oscillators, noise, filters, envelopes) in `packages/scene/src/audio/synth.ts`, so no audio files need licensing. Mobile uses the same code inside the DOM component.

### 6.9 Typography

- 2D overlay: **Geist** (UI) and **Geist Mono** (numbers, IDs, code), both OFL, bundled locally. Numbers always use `font-variant-numeric: tabular-nums`.
- 3D text: troika-three-text (drei `<Text>`) with Geist Mono for nameplates and gauges. Characters are pre-warmed at startup to avoid hitches.
- Split-flap glyphs: a canvas-generated atlas rendered from Geist Mono Bold, 64 glyphs (A–Z, 0–9, punctuation, space, block characters).

### 6.10 2D overlay style: "smoked instrument glass"

Not generic glassmorphism. The panels look like smoked acrylic instrument covers:
- Background `rgba(10,10,12,0.64)`, `backdrop-filter: blur(18px) saturate(1.08)`.
- Border `1px solid rgba(255,255,255,0.06)`, with an inner top highlight `linear-gradient(180deg, rgba(255,255,255,0.05), transparent 40%)`.
- Radius 12 px for panels, 8 px for controls, 999 px for pills.
- A 3 % opacity monochrome noise texture over the panels to kill banding.
- Dividers `rgba(255,255,255,0.05)`. Focus ring `0 0 0 2px #F4F1EA55`.
- Status pills use the state colours from section 6.11 at 14 % background and 100 % text.
- Density: 13 px base on desktop, 15 px on mobile. Line height 1.45. Monospace at 12.5 px for code and telemetry.
- Icons: Lucide, 1.5 px stroke.

### 6.11 Status vocabulary (single source of truth: `packages/protocol/src/status.ts`)

| State | Meaning | LED pattern | Colour | Sound | 2D badge |
|---|---|---|---|---|---|
| `dormant` | Definition at rest (Armory) | off; nameplate dim | – | – | grey dot |
| `queued` | Waiting for a concurrency slot | slow single-LED sweep, 2 s period | xenon 30 % | – | hollow circle |
| `starting` | Process spawning, init not yet received | all LEDs fade up 0→60 % | xenon | dock clunk | spinner |
| `thinking` | Model generating text | breathing 1.2 s, intensity ∝ tokens/sec | provider accent | – | pulsing dot |
| `tool` | Tool executing | fast chase, 0.35 s per cycle | provider accent | relay click | wrench icon |
| `delegating` | Waiting on a sub-agent | alternating halves, 0.8 s | provider accent + copper | – | branch icon |
| `awaiting_approval` | Blocked on a human | hard blink, 0.5 s on / 0.5 s off | sodium | chime | amber "Approve" pill |
| `rate_limited` | Provider rate limit; will retry or wait | double blink every 2 s, plus a reset countdown on the nameplate | sodium 60 % | – | clock icon with countdown |
| `paused` | User paused | steady 25 % | xenon | – | pause icon |
| `completed` | Finished successfully | steady green for 4 s, then fade | signal.green | rising tone | check |
| `failed` | Error | red strobe 3×, then steady red | signal.red | thud | cross with error code |
| `cancelled` | User or system cancelled | quick fade to off | text.secondary | – | slash |
| `unknown` | Not observable (e.g. Antigravity IDE station) | dim steady magnesium | antigravity | – | question mark |


---

## 7. System architecture

```
┌──────────────────────────── USER'S COMPUTER ─────────────────────────────┐
│                                                                          │
│  Null Desktop (Electron)                                                 │
│  ┌──────────────────────┐  MessagePort  ┌──────────────────────────────┐ │
│  │ Renderer (React)     │◄────────────►│ Core (utilityProcess)        │ │
│  │  • 3D Vault (R3F)    │   events /    │  • Orchestrator + Scheduler  │ │
│  │  • 2D Overlay        │   commands    │  • Provider adapters         │ │
│  │  • zustand store     │               │  • Null MCP server (per run) │ │
│  └──────────────────────┘               │  • Policy + Approvals        │ │
│  ┌──────────────────────┐               │  • Worktree manager          │ │
│  │ Main process         │               │  • SQLite store + blob store │ │
│  │  • tray, hotkeys     │               │  • Relay publisher (E2E)     │ │
│  │  • safeStorage       │               │  • Push notifier             │ │
│  │  • auto-update       │               └──────┬───────────┬───────────┘ │
│  │  • deep links        │                      │ spawn     │ IPC socket  │
│  └──────────────────────┘                      ▼           ▼             │
│                          claude  gemini  (antigravity?)  null-mcp, null-hook│
│                          each in its own git worktree                    │
└──────────────────────────────────────┬───────────────────────────────────┘
                                       │ ciphertext only (XChaCha20-Poly1305)
                                       ▼
                     ┌──────────────────────────────────┐
                     │ Supabase                         │
                     │  • Auth (magic link / GitHub)    │
                     │  • Realtime private channel      │
                     │    null:<user_id> (RLS)          │
                     │  • event_frames (encrypted, TTL) │
                     │  • devices, cores, pairing       │
                     └──────────────┬───────────────────┘
                                    │
                                    ▼
                  Null Mobile (Expo) — 3D Vault in a DOM component,
                  2D native overlay, push notifications, biometrics
```

### 7.1 Key architectural decisions (record them in `docs/DECISIONS.md` with these rationales)

1. **The core is a separate process.** It runs in an Electron `utilityProcess` so that a renderer crash or reload never kills running agents, and the same package runs headless as `null-core` on a server.
2. **Event sourcing.** The core emits an append-only sequence of typed events. Every client (desktop renderer, phone) reconstructs state with the same pure reducer from `packages/state`. This makes sync, replay, catch-up and the time-scrubber (section 26.16) come almost for free.
3. **Spawn official CLIs over subscription auth.** This is the only compliant way to use the user's Claude and Gemini subscriptions (section 3.1).
4. **Null's own MCP server** is injected into every agent run. It gives every provider the same powers: delegate to sub-agents, report progress, use shared memory, and request approval. That makes cross-provider sub-agents possible (a Claude agent can delegate to a Gemini agent and vice versa).
5. **Supabase as an untrusted relay.** It handles auth, presence and fan-out, but payloads are end-to-end encrypted, so security does not depend on the relay.
6. **One 3D scene codebase.** `packages/scene` is plain React Three Fiber for the web. Desktop renders it directly. Mobile renders it inside an **Expo DOM component** (`'use dom'`), so both platforms get the same materials and post-processing. The native layer handles navigation, sheets, haptics, camera and push. If DOM-component WebGL performance is unacceptable on a device, mobile falls back to the Schematic view (section 26.17).
7. **The renderer never re-renders React per token.** High-frequency values (tokens/sec, fill levels, LED phases) live in mutable refs and transient zustand subscriptions, read inside `useFrame`. React re-renders only on structural changes (agent added or removed, state change).

---

## 8. Technology stack

Pin exact versions in `package.json` after installing the latest stable releases on the day you build. Record the chosen versions in `docs/DECISIONS.md`.

| Area | Choice | Why |
|---|---|---|
| Monorepo | pnpm workspaces + Turborepo | Fast, strict, cached builds |
| Language | TypeScript (strict), ESM everywhere except where Electron or Expo need CJS shims | The user's stack |
| Desktop shell | Electron + electron-vite + electron-builder | The user's stack; utilityProcess; safeStorage |
| Desktop UI | React + Vite + Tailwind CSS | The user's stack |
| 3D | three.js, @react-three/fiber, @react-three/drei, @react-three/postprocessing, postprocessing, maath, three-stdlib, troika-three-text | Mature R3F ecosystem with PBR, transmission, reflector, environment, CameraControls and PerformanceMonitor |
| Mobile | Expo (latest SDK) + expo-router + EAS dev builds | DOM components; native modules (libsodium) need a dev build, not Expo Go |
| Mobile 2D | react-native-reanimated, react-native-gesture-handler, @gorhom/bottom-sheet, expo-haptics, expo-blur | Fluid native feel |
| State | zustand (with `subscribeWithSelector`) + immer for the reducer | Transient subscriptions for 3D |
| Validation | zod | Every boundary |
| Core process mgmt | execa + tree-kill | Cross-platform spawn and kill |
| MCP | @modelcontextprotocol/sdk | The official SDK for the Null MCP server |
| Local DB | better-sqlite3 + drizzle-orm (migrations via drizzle-kit) | Fast, synchronous, reliable |
| Logs | pino + pino-roll (rotating files), with redaction | Structured logs |
| Crypto | libsodium-wrappers-sumo (desktop/core/web), react-native-libsodium (mobile) | XChaCha20-Poly1305, X25519, Ed25519, sealed boxes |
| Backend | Supabase (Auth, Postgres, Realtime with private channels and RLS, pg_cron) | The user's stack |
| Push | expo-notifications + the Expo Push API, called from the core | Simple and cross-platform |
| Charts (2D) | visx (web); victory-native or custom Skia charts on mobile | Precise, themable |
| Code and diff views | Monaco Editor (desktop), a lightweight diff renderer with Shiki highlighting (mobile, lazy-loaded) | Readable diffs |
| Graph layout | elkjs | Mission DAG layout, mapped to 3D positions |
| Scheduling | croner | Schedules |
| Testing | vitest, @testing-library/react, Playwright (with the `_electron` launcher), Maestro (mobile E2E) | Full coverage |
| Lint and format | ESLint (typescript-eslint strict), Prettier | Consistency |
| CI | GitHub Actions (lint, typecheck, unit, desktop E2E under xvfb, builds), EAS Build for mobile | Release discipline |

---

## 9. Repository layout (create exactly this, adding files as needed)

```
null/
├── package.json                 # root scripts (section 39)
├── pnpm-workspace.yaml
├── turbo.json
├── tsconfig.base.json
├── .eslintrc.cjs  .prettierrc  .editorconfig  .gitignore  .nvmrc
├── .env.example                 # SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, NULL_ENV
├── README.md                    # what, install, login to CLIs, pair a phone, honest limits
├── docs/
│   ├── PROGRESS.md  DECISIONS.md  ARCHITECTURE.md  SECURITY.md  PROTOCOL.md
│   ├── CAPABILITIES.md          # written by the probe output template
│   └── THREAT_MODEL.md
├── apps/
│   ├── desktop/
│   │   ├── electron.vite.config.ts
│   │   ├── electron-builder.yml
│   │   ├── electron/
│   │   │   ├── main.ts          # app lifecycle, windows, single-instance lock
│   │   │   ├── core-host.ts     # spawns the core utilityProcess, bridges MessagePorts
│   │   │   ├── preload.ts       # contextBridge: window.null.{send, onEvent, ...}
│   │   │   ├── ipc-guards.ts    # sender validation, schema checks
│   │   │   ├── secure-store.ts  # safeStorage wrapper
│   │   │   ├── auth.ts          # Supabase PKCE via system browser + null:// deep link
│   │   │   ├── tray.ts  shortcuts.ts  notifications.ts  updater.ts  menu.ts
│   │   │   └── csp.ts
│   │   └── src/                 # renderer
│   │       ├── main.tsx  App.tsx  router.tsx
│   │       ├── transport/local.ts   # MessagePort transport implementing ClientTransport
│   │       ├── overlay/         # 2D panels (shared design system from packages/ui)
│   │       ├── screens/         # Vault, Missions, AgentDetail, Inspector, Ledger, Forge, Approvals, Diffs, Devices, Settings, Health, Schedules, Council
│   │       └── styles/
│   └── mobile/
│       ├── app.config.ts  eas.json
│       ├── app/                 # expo-router
│       │   ├── _layout.tsx  (auth)/  (tabs)/vault.tsx missions.tsx agents.tsx ledger.tsx approvals.tsx settings.tsx
│       │   ├── agent/[runId].tsx  inspector/[runId].tsx  mission/[id].tsx  forge/[agentId].tsx  pair.tsx  diff/[taskId].tsx
│       ├── components/
│       │   ├── VaultDom.tsx     # 'use dom' wrapper around packages/scene
│       │   └── ...native components
│       └── lib/ transport/relay.ts  crypto.ts  push.ts  biometrics.ts  secure.ts
├── packages/
│   ├── protocol/   # zod schemas: events, commands, status, agent definitions, plans, errors; version constants
│   ├── state/      # pure reducer, selectors, zustand store factory, transient channels
│   ├── core/       # the engine (section 10 onwards); bin: null-core, null-mcp, null-hook
│   ├── scene/      # R3F Vault: components, materials, shaders, quality tiers, camera rig, audio synth
│   ├── ui/         # web 2D component library (panels, pills, tables, charts, command palette)
│   ├── crypto/     # libsodium wrappers with identical APIs for node, web and RN (platform entry points)
│   ├── relay/      # Supabase client wrapper: channel join, framing, batching, catch-up, presence
│   └── sim/        # simulator provider, scenarios, recorded CLI fixtures
├── supabase/
│   ├── config.toml
│   ├── migrations/              # section 22
│   └── seed.sql
├── assets/
│   ├── hdri/  textures/  models/  LICENSES.md
│   └── src/blender/             # bake_vault.py, export scripts
└── .github/workflows/ci.yml  release.yml
```

---

## 10. Core engine overview (`packages/core`)

```
packages/core/src/
├── index.ts                  # createCore(config): Core
├── bin/null-core.ts          # headless entry (section 24.9)
├── bin/null-mcp.ts           # MCP stdio server spawned per agent run
├── bin/null-hook.ts          # Claude Code hook receiver → core socket
├── config/                   # paths, defaults, env parsing
├── bus/
│   ├── event-bus.ts          # sequencer, append to SQLite, fan-out to transports
│   └── command-router.ts     # validates, authorizes and dispatches commands
├── store/
│   ├── db.ts  schema.ts  migrations/
│   ├── blobs.ts              # content-addressed blob store (sha256, gzip)
│   └── repos/*.ts            # typed repositories
├── providers/
│   ├── types.ts              # ProviderAdapter interface (section 11)
│   ├── registry.ts
│   ├── probe.ts              # capability probe (section 14)
│   ├── claude-code/ adapter.ts parser.ts args.ts hooks.ts permission.ts
│   ├── gemini-cli/  adapter.ts parser.ts args.ts settings.ts
│   ├── antigravity/ adapter.ts station.ts
│   ├── anthropic-api/ adapter.ts
│   ├── gemini-api/  adapter.ts
│   └── sim/  (re-exported from packages/sim)
├── agents/
│   ├── definitions.ts        # CRUD, versioning, validation
│   ├── templates.ts          # built-in agent templates (section 12.5)
│   └── prompt-assembly.ts    # builds the full prompt; records every part for the Inspector
├── runs/
│   ├── run-manager.ts        # lifecycle of agent instances
│   ├── supervisor.ts         # timeouts, budgets, heartbeats, kill trees
│   └── usage.ts              # token accounting, buckets, cost
├── orchestration/
│   ├── mission.ts  planner.ts  dag.ts  scheduler.ts  review.ts  merge.ts  report.ts
│   ├── council.ts
│   ├── schedules.ts
│   └── delegation.ts         # Null sub-agents via MCP
├── mcp/
│   ├── server.ts             # tool implementations (section 13)
│   └── ipc-client.ts         # null-mcp ↔ core over local socket
├── policy/
│   ├── policy.ts             # evaluate(toolCall, agent, run) → allow | ask | deny
│   ├── approvals.ts          # queue, timeouts, first-responder-wins
│   └── redaction.ts
├── git/
│   ├── worktrees.ts  diff.ts  merge.ts
├── transports/
│   ├── local-port.ts         # Electron MessagePort
│   ├── relay-publisher.ts    # encrypt, batch, broadcast, persist frames
│   └── push.ts               # Expo push
├── quota/
│   └── windows.ts            # rolling window estimates and rate-limit parsing
└── health/
    └── health.ts             # self-checks, CLI presence, disk, DB, relay status
```

---

## 11. Provider adapter contract (`providers/types.ts`)

```ts
export type ProviderId = 'claude-code' | 'gemini-cli' | 'antigravity' | 'anthropic-api' | 'gemini-api' | 'sim';

export interface ProviderCapabilities {
  installed: boolean;
  version: string | null;
  headless: boolean;                 // can run non-interactively
  streaming: boolean;                // emits incremental events
  multiTurnStdin: boolean;           // accepts follow-up messages on a live process
  resume: boolean;                   // can resume a session by id
  nativeSubagents: boolean;          // has its own sub-agent mechanism
  mcp: boolean;                      // accepts MCP server config
  permissionPromptTool: boolean;     // can route permission prompts to an MCP tool
  hooks: boolean;                    // lifecycle hooks
  reportsUsage: boolean;             // token usage in output
  reportsCost: boolean;              // cost in output
  partialMessages: boolean;          // token-level deltas
  models: ModelInfo[];               // discovered or registry-seeded
  authState: 'ok' | 'required' | 'unknown';
  notes: string[];                   // human-readable probe notes
  rawHelp?: string;                  // captured --help output (stored as a blob)
}

export interface StartRunInput {
  runId: string;
  agent: ResolvedAgentDefinition;    // definition + version + overrides
  prompt: AssembledPrompt;           // section 12.4, every part tagged
  cwd: string;                       // worktree or workspace
  mcpEndpoint: McpInjection;         // how to inject null-mcp for this run
  env: Record<string, string>;       // minimal, allow-listed (section 31.7)
  signal: AbortSignal;
}

export interface RunHandle {
  runId: string;
  pid: number | null;
  sendUserMessage(text: string): Promise<void>;   // throws if !multiTurnStdin
  interrupt(): Promise<void>;                     // soft stop (SIGINT or protocol interrupt)
  kill(reason: string): Promise<void>;            // hard stop, kills the whole tree
  done: Promise<RunResult>;
}

export interface ProviderAdapter {
  id: ProviderId;
  probe(): Promise<ProviderCapabilities>;
  start(input: StartRunInput, emit: (e: AdapterEvent) => void): Promise<RunHandle>;
}

/** Normalized events every adapter must emit (mapped to protocol events by RunManager). */
export type AdapterEvent =
  | { kind: 'init'; sessionId: string | null; model: string | null; tools: string[]; mcpServers: { name: string; status: string }[]; permissionMode: string | null; raw: unknown }
  | { kind: 'text.delta'; messageId: string; text: string; parentToolUseId: string | null }
  | { kind: 'thinking.delta'; messageId: string; text: string; parentToolUseId: string | null }
  | { kind: 'message.final'; messageId: string; role: 'assistant'; blocks: ContentBlock[]; usage: Usage | null; parentToolUseId: string | null; raw: unknown }
  | { kind: 'tool.call'; toolUseId: string; name: string; input: unknown; parentToolUseId: string | null }
  | { kind: 'tool.result'; toolUseId: string; isError: boolean; content: unknown; parentToolUseId: string | null }
  | { kind: 'subagent.native.start'; toolUseId: string; subagentType: string | null; description: string | null }
  | { kind: 'subagent.native.stop'; toolUseId: string }
  | { kind: 'usage'; usage: Usage; cumulative: boolean }
  | { kind: 'rate_limit'; resetAt: string | null; message: string }
  | { kind: 'stderr'; line: string }
  | { kind: 'result'; ok: boolean; subtype: string; numTurns: number | null; durationMs: number | null; costUsd: number | null; usage: Usage | null; text: string | null; raw: unknown }
  | { kind: 'parse_error'; line: string; error: string };

export interface Usage {
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
  thinkingTokens?: number;          // if reported separately
  toolTokens?: number;              // if reported separately (Gemini)
  model?: string;                   // per-model attribution when the CLI reports several
}
```

Rules:
- Adapters are **pure translators** plus process management. Policy, budgets, persistence and events belong to `RunManager`.
- Every raw line from stdout is kept (as a blob, referenced from the event) so the Inspector can show the exact original JSON.
- Unknown event types are never dropped. Emit them as `{kind:'parse_error'}`, or better, as a generic `raw` event, so the Inspector can show them and the adapter can be improved later.
- Stdout is parsed line by line with a robust NDJSON splitter that handles partial lines and lines larger than 1 MB.

### 11.1 Claude Code adapter (`providers/claude-code`)

**Invocation (assemble with `args.ts`, verify every flag with the probe):**

```
claude -p
  --input-format stream-json            # multi-turn over stdin (verify)
  --output-format stream-json
  --verbose                             # required with stream-json output (verify)
  --include-partial-messages            # token deltas (verify; optional)
  --model <alias-or-id>                 # e.g. opus | sonnet | haiku or a full id
  --append-system-prompt <file-or-text> # Null's fragments + the agent prompt (section 12.4)
  --mcp-config <runDir>/mcp.json        # injects null-mcp (and the agent's own MCP servers)
  --permission-prompt-tool mcp__null__approve   # routes permission prompts to Null (verify)
  --allowedTools "<comma list>"  --disallowedTools "<comma list>"
  --max-turns <n>
  --settings <runDir>/settings.json     # injects hooks → null-hook (verify)
  --agents '<json>'                     # native sub-agent definitions from the roster (verify)
  [--resume <sessionId>]                # for continued chats
  [--permission-mode <mode>]            # default | acceptEdits | plan (never bypass unless unsafe)
```

- `cwd` = the task worktree.
- Stdin message format *(verify)*: one JSON object per line, `{"type":"user","message":{"role":"user","content":[{"type":"text","text":"..."}]}}`.
- Parse output events *(verify the exact shapes against real output and save fixtures)*:
  - `{"type":"system","subtype":"init", session_id, model, tools, mcp_servers, permissionMode, cwd}` → `init`
  - `{"type":"assistant","message":{id, content:[text|thinking|tool_use], usage}, parent_tool_use_id}` → `message.final` plus a `tool.call` for each `tool_use` block
  - `{"type":"user","message":{content:[tool_result]}, parent_tool_use_id}` → `tool.result`
  - `{"type":"stream_event","event":{...raw API delta...}, parent_tool_use_id}` → `text.delta` / `thinking.delta`
  - `{"type":"result", subtype, is_error, num_turns, duration_ms, total_cost_usd, usage, result, session_id}` → `result`
  - A `tool_use` of the Task/Agent tool (name `Task`, or whatever the probe finds) → `subagent.native.start`. Its matching `tool_result` → `subagent.native.stop`. Messages whose `parent_tool_use_id` equals that id belong to that native sub-agent: RunManager creates a **virtual child run** for it, so it gets its own pod, tank and ledger lines.
- Rate limits: detect them by result subtype, error text or stderr patterns (`rate limit`, `usage limit`, `429`, `reset`). Parse any timestamp or relative time into `resetAt`. Store the raw text.
- Hooks (`--settings`): register `PreToolUse`, `PostToolUse`, `Notification`, `Stop`, `SubagentStop`, `SessionStart`, `PreCompact` and `UserPromptSubmit` *(verify the list)*, all with the command `null-hook <event>`. `null-hook` reads the hook JSON from stdin, sends it to the core over the per-run IPC socket, and exits 0 within 2 s. It must never block the agent. Hooks are a **secondary** telemetry source; stream-json is primary. Deduplicate on `tool_use_id`.
- Interrupt: write a control interrupt message if stream-json input supports one *(verify)*, otherwise SIGINT, then SIGTERM after 5 s, then tree-kill after 10 s.
- Session continuity: store `session_id` from `init`. "Continue chat" uses `--resume`.

### 11.2 Gemini CLI adapter (`providers/gemini-cli`)

**Invocation (verify every flag):**

```
gemini
  -p "<prompt>"                          # non-interactive (verify)
  --output-format stream-json            # or json if stream-json is unavailable (verify)
  -m <model>
  --approval-mode <default|auto_edit>    # never yolo unless the agent is marked unsafe (verify)
  [--include-directories <...>]
```

- Configuration is injected through a **workspace settings file** written to `<worktree>/.gemini/settings.json` (Null adds `.gemini/` to that worktree's `.git/info/exclude`, never to the user's tracked `.gitignore`). It contains:
  - `mcpServers.null` → `{ "command": "<abs path to node>", "args": ["<abs path>/null-mcp.js"], "env": { "NULL_RUN_TOKEN": "<per-run token>", "NULL_CORE_SOCKET": "<path>" }, "trust": false }`
  - tool allow and deny lists *(verify key names, e.g. `tools.core`, `tools.exclude`)*, derived from the agent policy
  - the context file name for the agent's instructions *(verify, e.g. `context.fileName`)*. Null writes the assembled system prompt to `<worktree>/.gemini/NULL_AGENT.md` and points the setting at it, or uses the CLI's system-prompt override mechanism if the probe finds one.
- **Approvals.** Headless Gemini cannot prompt a human. Null's policy decides up front: tools the agent may run freely go in the allow list; tools that need approval are **removed from the native set**, and Null's gated equivalents are exposed through MCP instead: `null.shell` (run a command) and `null.write_file` / `null.edit_file`. Each of these calls the approval flow (section 19) before executing inside the worktree. This gives Gemini the same human-in-the-loop guarantees as Claude.
- Parse events *(verify shapes; save fixtures)*: `init`, `message` (with role and delta text), `tool_use`, `tool_result`, `error`, and `result` with stats (per-model token counts, tool-call counts, duration). Map them to `AdapterEvent`s.
- If only `--output-format json` exists (no streaming), the adapter still emits `starting` → `thinking` (with an indeterminate throughput estimate marked `≈`) → final events when the process exits. The UI shows "streaming unavailable" on the pod.
- Multi-turn: if the probe finds a resume or session mechanism, use it. Otherwise a follow-up message starts a new process with a **continuation prompt**: Null's transcript summary plus the last N turns, assembled by `prompt-assembly.ts` and fully visible in the Inspector, flagged `continuation:synthetic`.

### 11.3 Antigravity adapter and station (`providers/antigravity`)

- Probe: find the binary on PATH (try `antigravity`, `agy` and the platform-specific install paths), run `--version` and `--help`, and search the help output for non-interactive or agent flags. Record everything in `docs/CAPABILITIES.md`.
- If headless agent mode exists: implement `start()` like the other adapters, with stream parsing if available.
- If not: `capabilities.headless = false`. The adapter's `start()` throws `PROVIDER_NOT_HEADLESS`, and the UI never offers Antigravity as an agent provider. Instead it offers the **IDE station** (`station.ts`):
  - `openWorktree(path)` runs the IDE launcher with the path.
  - `watch(path)` uses chokidar plus a `git status --porcelain` poll every 3 s to emit `station.files_changed` events (file, +/- lines). This feeds a special pod (magnesium accent, state `unknown`, nameplate "ANTIGRAVITY · HUMAN").
  - The station can be stopped from the UI, which only stops watching.

### 11.4 Direct API adapters

- `anthropic-api`: `@anthropic-ai/sdk` Messages API with streaming, tool use (Null's MCP tools exposed as native tools, executed through the same policy and approvals), usage from `message_delta` / `message_stop`, and cost from the price table. The API key comes from safeStorage. Used for lightweight agents (planner, judge, summarizer) when the user prefers API billing, or when CLI quotas are exhausted and the agent's fallback says so.
- `gemini-api`: `@google/genai` with streaming, function calling and usage metadata, otherwise as above.
- Both enforce the same budgets and policy. Both are labelled "API (billed)" in the UI, so the user never confuses them with subscription usage.

### 11.5 Sim adapter (`packages/sim`)

A deterministic fake provider that emits realistic `AdapterEvent` streams from scenario scripts with a seeded RNG, in real time or accelerated (×1, ×5, ×20). Scenarios:

| Scenario | Content |
|---|---|
| `idle` | Nothing runs; the core breathes |
| `single-coder` | One Claude-like agent: reads files, edits, runs tests, completes |
| `mission-6` | Planner, 6 tasks over 3 parallel lanes, review, merge |
| `subagent-storm` | Depth 3, fan-out 4, mixed providers |
| `approval-heavy` | 10 approvals in 2 minutes |
| `rate-limit` | Hits a limit, counts down, resumes |
| `long-context` | Fills a context tank to 98 % |
| `error-cascade` | A crash, a parse error, a policy denial, a budget exceeded |
| `council-3` | 3 agents plus a judge |
| `replay:<fixture>` | Replays a recorded real CLI transcript from `fixtures/` |

The sim provider is always labelled `SIM` (phosphor green) and **never** contributes to the Ledger's real totals (it has its own filter).

---

## 12. Agents and sub-agents

### 12.1 Agent definition schema (`packages/protocol/src/agent.ts`)

```ts
export const AgentDefinition = z.object({
  id: z.string().uuid(),
  version: z.number().int().positive(),            // increments on each save; runs pin a version
  name: z.string().min(1).max(48),                 // shown on the nameplate (uppercase in 3D)
  slug: z.string().regex(/^[a-z0-9-]{2,40}$/),     // used for native sub-agent names and @mentions
  description: z.string().max(500),                // used by planners and delegators to choose agents
  provider: z.enum(['claude-code','gemini-cli','antigravity','anthropic-api','gemini-api','sim']),
  model: z.string(),                               // alias or id; validated against the model registry
  fallback: z.object({ agentId: z.string().uuid(), on: z.array(z.enum(['rate_limited','auth_required','crashed'])) }).optional(),
  systemPrompt: z.string().max(40_000),            // the agent's own instructions
  outputContract: z.object({                        // optional structured output
    kind: z.enum(['free','json']),
    jsonSchema: z.record(z.unknown()).optional(),   // validated with ajv when kind = json
  }).default({ kind: 'free' }),
  tools: z.object({
    allow: z.array(z.string()).default([]),        // provider tool names, or groups like @read, @write, @shell, @web
    deny: z.array(z.string()).default([]),
    nullTools: z.array(z.enum(['delegate','delegate_async','await','report_progress','memory_get','memory_put','memory_list','request_approval','shell','write_file','edit_file','ask_human'])).default(['report_progress','memory_get','memory_put','memory_list']),
  }),
  permissions: z.object({
    mode: z.enum(['ask','auto_edit','read_only','plan']).default('ask'),
    unsafe: z.boolean().default(false),            // enables bypass flags; red banner forever
    pathScope: z.enum(['worktree','workspace','readonly']).default('worktree'),
    commandAllow: z.array(z.string()).default([]), // regexes auto-approved for shell
    commandDeny: z.array(z.string()).default(['rm\\s+-rf\\s+/', 'curl[^|]*\\|\\s*(sh|bash)', 'git\\s+push', 'npm\\s+publish']),
    networkNote: z.string().optional(),            // informational; CLIs differ in what they can sandbox
  }),
  limits: z.object({
    maxTurns: z.number().int().min(1).max(500).default(60),
    timeoutSec: z.number().int().min(30).max(86_400).default(3_600),
    maxTokens: z.number().int().positive().optional(),     // input+output across the run, including sub-agents if inherit = true
    maxCostUsd: z.number().positive().optional(),          // reported or estimated cost
    inheritToSubagents: z.boolean().default(true),
  }),
  subagents: z.object({
    roster: z.array(z.string().uuid()).default([]),        // agents this agent may delegate to
    allowInline: z.boolean().default(false),               // may define an ad-hoc sub-agent at runtime
    mode: z.enum(['native','null','both']).default('both'),
    maxDepth: z.number().int().min(0).max(5).default(2),
    maxFanout: z.number().int().min(0).max(12).default(4),
  }),
  mcpServers: z.array(z.object({                           // the agent's own extra MCP servers
    name: z.string(), command: z.string(), args: z.array(z.string()).default([]),
    envRefs: z.array(z.string()).default([]),              // names of secrets in safeStorage; values never stored here
  })).default([]),
  appearance: z.object({
    shell: z.enum(['anodized-black','raw-aluminium','titanium','ceramic-white']).default('anodized-black'),
    accentOverride: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
    glyph: z.string().max(2).optional(),                   // engraved on the pod
    rackSlot: z.number().int().min(0).max(47).optional(),
  }),
  tags: z.array(z.string()).default([]),
  createdAt: z.string(), updatedAt: z.string(),
});
```

### 12.2 Versioning

Each save creates an immutable `agent_versions` row. Runs reference `(agentId, version)`. The Forge shows a version history with a diff (prompt diff, setting diff) and "restore this version" (which creates a new version with the old content).

### 12.3 Sub-agent mechanics

1. **Native (Claude Code).** The roster is translated into the `--agents` JSON *(verify the format)*: `{ "<slug>": { "description", "prompt", "tools": [...], "model" } }`, but only for roster members whose provider is `claude-code`. Claude decides when to use them through its Task tool. Null tracks them through `parent_tool_use_id` and hooks, and creates virtual child runs (section 11.1).
2. **Null delegation (any provider → any provider).** The agent calls the MCP tool `null.delegate({ agent: "<slug>", task, context?, files?, expect?: 'text'|'json', jsonSchema? })`. The core:
   - checks the roster (or `allowInline`), depth, fan-out, global concurrency and the inherited budget;
   - runs policy: delegation itself may require approval if the agent's `permissions.mode` is `ask` and the setting `approveDelegations` is on;
   - creates a child run with `parentRunId`, using the **same worktree** for read-only roles, or a **child worktree** branched from the parent's current HEAD for write roles (merged back when the child finishes, with conflicts surfaced as an approval);
   - blocks until the child completes (`delegate`), or returns a handle immediately (`delegate_async` plus `await`);
   - returns `{ status, summary, output, filesChanged, usage }` to the parent. `summary` is produced by the child's final message; Null never invents it.
   - MCP tool timeout: set the CLI's MCP timeout to the child's `timeoutSec + 60` via the environment or settings *(verify the variable name, e.g. `MCP_TOOL_TIMEOUT` for Claude Code)*. If the CLI cannot wait that long, the tool returns `{status:'running', handle}` and tells the agent to call `null.await(handle)`.
3. **Budget inheritance.** A child's token usage counts toward its ancestors' `maxTokens` when `inheritToSubagents` is true. Exceeding a budget kills the subtree, emits `run.budget_exceeded`, and returns an error to the parent tool call.
4. **Loop protection.** An agent may not delegate to an ancestor with the same task hash (sha256 of slug + normalized task). Total live runs are capped by the `maxLiveRuns` setting (default 12).

### 12.4 Prompt assembly (`agents/prompt-assembly.ts`)

Every prompt Null sends is built from **tagged parts**, all stored and shown in the Inspector:

| Part | Source | Example |
|---|---|---|
| `null.preamble` | Fixed Null text, versioned | "You are running inside Null, an orchestrator. Your run id is … Use the `null` MCP tools to delegate, report progress and store notes. Do not attempt to modify files outside your working directory." |
| `null.policy` | Generated from the agent's permissions | "You may not run `git push`. Shell commands require approval except: …" |
| `null.roster` | Generated from the sub-agent roster | "Available sub-agents: `reviewer` – reviews diffs …; `researcher` – …" |
| `agent.system` | `AgentDefinition.systemPrompt` | the user's text |
| `task.spec` | Mission task or user message | "Implement the login form … Acceptance: …" |
| `task.context` | Upstream task outputs, selected files, shared memory | "Output from task T2: …" |
| `output.contract` | If `outputContract.kind = json` | "Respond with only JSON matching this schema: …" |
| `continuation` | Synthetic continuation for providers without resume | "Summary so far: …" |

For Claude Code, `null.*` + `agent.system` + `output.contract` go through `--append-system-prompt` and the rest goes as the user message. For Gemini CLI, the system parts go into the context file and the rest into `-p`. For the APIs, they go into `system` and `messages`. The Inspector shows each part with its byte size and an estimated token count (labelled `≈`, computed with a fast tokenizer approximation: `ceil(chars/3.8)`, or the API's count-tokens endpoint when an API key exists).

### 12.5 Built-in agent templates (seeded on first run, fully editable)

| Template | Provider | Model default | Role |
|---|---|---|---|
| `architect` | claude-code | opus | Plans missions; writes the task DAG JSON |
| `builder` | claude-code | sonnet | Implements tasks in its worktree |
| `scout` | gemini-cli | (registry default Pro) | Large-context codebase reading, research and summaries; read-only |
| `reviewer` | gemini-cli | (registry default Pro) | Reviews diffs produced by Claude agents (opposite-model review) |
| `critic` | claude-code | sonnet | Reviews diffs produced by Gemini agents |
| `tester` | claude-code | sonnet | Writes and runs tests; needs shell approval |
| `scribe` | gemini-cli | (registry default Flash-class) | Docs and changelog |
| `judge` | claude-code | opus | Council judge; JSON verdict |
| `resolver` | claude-code | sonnet | Resolves merge conflicts |
| `sim-worker` | sim | sim | For demos |

Seed each with a high-quality system prompt (200–600 words each): role, constraints, output format, how to use the Null tools, and when to delegate. Write all of these prompts in `packages/core/src/agents/templates.ts`, in full.


---

## 13. The Null MCP server (`bin/null-mcp.ts`, `mcp/server.ts`)

`null-mcp` is spawned **by the CLI** (stdio transport) for each run, from the injected MCP config. It authenticates to the core over a local IPC socket (a Unix domain socket in the app data dir with mode 0600, or a Windows named pipe with a per-user ACL), using `NULL_RUN_TOKEN`: 32 random bytes, valid for one run only and revoked at run end. Every call is checked against the run's agent policy **in the core**, not in `null-mcp`.

| Tool | Input (zod) | Behaviour |
|---|---|---|
| `approve` | `{ tool_name: string, input: unknown, tool_use_id?: string }` | Target of Claude Code's `--permission-prompt-tool` *(verify the contract)*. The core evaluates policy: allow (auto), deny (with reason), or ask (creates an approval and waits for a device). Returns text content with JSON `{"behavior":"allow","updatedInput":{...}}` or `{"behavior":"deny","message":"..."}` *(verify)*. The human may edit the input before allowing (e.g. tweak a command); the edited input goes into `updatedInput`, and the edit is logged and shown in the Inspector. |
| `delegate` | `{ agent: string, task: string, context?: string, files?: string[], expect?: 'text'\|'json', jsonSchema?: object, timeoutSec?: number }` | Section 12.3. Blocking. |
| `delegate_async` | same | Returns `{ handle }`. |
| `await` | `{ handle: string, timeoutSec?: number }` | Waits for one handle; returns the child result or `{status:'running'}`. |
| `report_progress` | `{ message: string, percent?: number, step?: string }` | Emits `run.progress`. Shown on the nameplate's second line and in the timeline. |
| `memory_get` / `memory_put` / `memory_list` | `{ key }` / `{ key, value (≤64 KB), note? }` / `{ prefix? }` | Mission-scoped shared memory (SQLite). Puts emit events. Values are untrusted text and are always shown as such. |
| `request_approval` | `{ title: string, detail: string, risk: 'low'\|'medium'\|'high' }` | The agent explicitly asks the human a yes/no question. |
| `ask_human` | `{ question: string, choices?: string[] }` | Free-text or multiple-choice answer from any device. |
| `shell` | `{ command: string, timeoutSec?: number }` | Gated shell for providers without native approval routing (Gemini). Policy check, then approval if needed, then execute in the worktree with execa (`shell: true` only after the policy check, `cwd` locked to the worktree, environment allow-listed). Output is capped at 256 KB, with the full output in a blob. |
| `write_file` / `edit_file` | `{ path, content }` / `{ path, oldText, newText }` | Gated writes; the path must resolve inside the worktree after `realpath` (no symlink escape). |

Every tool call creates the events `mcp.call` and `mcp.result` (section 15), linked to the run.

---

## 14. Capability probe (`providers/probe.ts`)

Runs at first launch, when the user presses "Re-probe" in Settings, and automatically when a CLI's `--version` output changes (checked every 6 hours and at startup).

For each provider:
1. Locate the binary: PATH, then known install locations per OS (npm global prefix, Homebrew, `%APPDATA%\npm`, `~/.local/bin`, etc.).
2. `--version` (5 s timeout).
3. `--help`, plus help for relevant subcommands, captured to blobs.
4. Flag detection: search the help text for each flag the adapter wants (`--output-format`, `stream-json`, `--input-format`, `--include-partial-messages`, `--permission-prompt-tool`, `--mcp-config`, `--append-system-prompt`, `--agents`, `--settings`, `--max-turns`, `--resume`, `--approval-mode`, `-m`, etc.) and set the capability flags.
5. Optional **live smoke test**, run only when the user clicks *"Run smoke test (uses a few tokens)"*: a one-turn prompt (`Reply with exactly: NULL_OK`) with tools disabled. It captures the real event stream, saves it as a scrubbed fixture (paths and ids replaced) under the app data dir, validates the parser against it, and sets `authState`.
6. Write a human-readable summary to the Health screen and to `docs/CAPABILITIES.md` (development builds only).

The adapters read capabilities at run start and change their flags accordingly. For example, without `--include-partial-messages` there are no deltas, so the UI shows throughput as "per-message".

---

## 15. Event protocol (`packages/protocol/src/events.ts`)

### 15.1 Envelope

```ts
export const EventEnvelope = z.object({
  v: z.literal(1),
  seq: z.number().int().nonnegative(),   // strictly increasing per core
  coreId: z.string().uuid(),
  ts: z.string(),                        // ISO-8601 with ms, core clock
  type: EventType,                       // union discriminator below
  missionId: z.string().uuid().nullable(),
  runId: z.string().uuid().nullable(),
  parentRunId: z.string().uuid().nullable(),
  payload: z.unknown(),                  // validated per type
  blobRefs: z.array(z.string()).default([]), // sha256 of large attachments (full tool output, raw lines)
});
```

### 15.2 Event types (each has its own payload schema; write all of them)

**Core and health**
`core.started` · `core.stopping` · `core.heartbeat` (every 5 s: uptime, live runs, queue length, cpu %, rss) · `core.health` · `provider.probed` · `provider.auth_changed` · `settings.changed` · `device.paired` · `device.revoked` · `device.presence` · `relay.status`

**Agents**
`agent.created` · `agent.updated` (new version) · `agent.deleted` · `agent.restored`

**Runs (agent instances)**
`run.queued` · `run.starting` · `run.init` (model, sessionId, tools, MCP servers, permission mode, cwd, CLI version, the assembled prompt parts as blob refs) · `run.state` (the status from section 6.11, plus the reason) · `run.text.delta` (batched, see 15.3) · `run.thinking.delta` · `run.message` (final assistant message, blocks) · `run.tool.call` · `run.tool.result` · `run.progress` · `run.usage` (per-message and cumulative) · `run.context` (context used vs window) · `run.rate_limited` (resetAt) · `run.subagent.native.start` · `run.subagent.native.stop` · `run.delegation.requested` · `run.delegation.started` (child runId) · `run.delegation.completed` · `run.budget_warning` (80 %) · `run.budget_exceeded` · `run.stderr` (rate-limited, 10 lines/s max) · `run.parse_error` · `run.raw` (unknown event preserved) · `run.completed` · `run.failed` (error code, section 30) · `run.cancelled` · `run.files_changed` (from git diff --numstat, every 10 s while active and at end)

**MCP and approvals**
`mcp.call` · `mcp.result` · `approval.requested` (tool, input preview, risk, policy reason, expiresAt) · `approval.resolved` (by deviceId, decision, editedInput?, latencyMs) · `approval.expired` · `human.question` · `human.answered`

**Missions**
`mission.created` · `mission.planning` · `mission.plan_ready` (DAG) · `mission.plan_approved` · `mission.task.state` · `mission.review.result` · `mission.merge.state` · `mission.tests.result` · `mission.report_ready` · `mission.completed` · `mission.failed` · `mission.cancelled`

**Councils and schedules**
`council.started` · `council.member.completed` · `council.verdict` · `schedule.created` · `schedule.fired` · `schedule.updated` · `schedule.deleted`

**Memory and stations**
`memory.put` · `station.opened` · `station.files_changed` · `station.closed`

**Quota**
`quota.window` (per provider: window start/end, tokens used, runs, last rate-limit, estimate flag)

### 15.3 Batching and rates

- Text and thinking deltas are coalesced per run every **50 ms** on the local transport and every **150 ms** on the relay.
- `run.usage` is sent at most every **500 ms** per run (local) and every **1 s** (relay), plus once on every final message.
- `core.heartbeat` every 5 s; `quota.window` every 30 s and on change.
- The relay publisher packs events into **frames**: up to 150 ms or 48 KB of plaintext, whichever comes first. Each frame is encrypted as a whole (section 21.4).
- Big payloads (tool results over 8 KB, raw lines, diffs, assembled prompts) travel as **blob refs**. Clients fetch them on demand: locally through the MessagePort, remotely with the `blob.get` command; the core answers with encrypted chunks of 32 KB.

### 15.4 Snapshots

Every 2 000 events, and at shutdown, the core writes a **state snapshot** (the reducer output, without deltas). Clients joining late load the latest snapshot plus the events after it. Snapshots go to the relay encrypted, like frames.

---

## 16. Command protocol (`packages/protocol/src/commands.ts`)

### 16.1 Envelope

```ts
export const CommandEnvelope = z.object({
  v: z.literal(1),
  id: z.string().uuid(),               // idempotency key; the core keeps the last 10 000 ids
  deviceId: z.string().uuid(),
  ts: z.string(),                      // must be within ±120 s of core time (replay window)
  type: CommandType,
  payload: z.unknown(),
  sig: z.string(),                     // Ed25519 signature (base64) over canonical JSON of the fields above
});
```

### 16.2 Commands (each with a payload schema and a required capability)

| Command | Payload | Capability |
|---|---|---|
| `run.start` | agentId, workspaceId, prompt, options (model override, worktree: new/shared/readonly) | `operate` |
| `run.message` | runId, text | `operate` |
| `run.interrupt` / `run.cancel` / `run.pause` / `run.resume` | runId | `operate` |
| `mission.start` | workspaceId, goal, plannerAgentId, autoApprovePlan:boolean, concurrency, budget | `operate` |
| `mission.plan.approve` / `mission.plan.edit` | missionId, plan? | `operate` |
| `mission.cancel` / `mission.retry_task` | missionId, taskId? | `operate` |
| `council.start` | workspaceId, prompt, memberAgentIds[], judgeAgentId | `operate` |
| `approval.resolve` | approvalId, decision: allow/deny, editedInput?, remember?: 'once'/'run'/'agent' | `approve` (high risk requires a biometric attestation flag set by mobile) |
| `human.answer` | questionId, answer | `operate` |
| `agent.upsert` / `agent.delete` / `agent.restore_version` | definition / id / version | `configure` |
| `schedule.upsert` / `schedule.delete` | schedule | `configure` |
| `workspace.add` / `workspace.update` / `workspace.remove` | path (desktop only), settings | `configure` (desktop-only for `add`) |
| `settings.update` | partial settings (allow-listed keys only from mobile) | `configure` |
| `station.open` | provider: 'antigravity', path | `operate` (desktop only) |
| `blob.get` | sha256, offset | `observe` |
| `snapshot.get` | sinceSeq? | `observe` |
| `device.revoke` | deviceId | `admin` (desktop only, or mobile with biometric) |
| `probe.run` / `probe.smoke` | provider | `configure` |

Device capabilities are set at pairing (default: `observe`, `operate` and `approve`; `configure` on; `admin` off for mobile) and can be edited on the Devices screen.

---

## 17. Telemetry: tokens, context, throughput, cost, quota

### 17.1 Per-run metrics (live, in state)

- `tokens.input`, `tokens.output`, `tokens.cacheRead`, `tokens.cacheWrite`, `tokens.thinking` (if reported), and `tokens.total`.
- `tokens.subtreeTotal`: this run plus all descendants.
- `context.used`: the latest request's input + cacheRead + cacheWrite (the effective prompt size). `context.window` comes from the model registry. `context.pct`.
- `throughput.tps`: output tokens/sec as an exponential moving average (α = 0.3) over deltas. If only per-message usage exists, it is computed per message and labelled "per-msg".
- `latency.ttftMs`: time to first token after each user message or tool result.
- `turns`, `toolCalls`, `toolErrors`, `approvalsPending`, `approvalWaitMs` (cumulative time blocked on humans).
- `cost.reportedUsd` (from the CLI) and `cost.estimatedUsd` (from the price table), with `cost.basis: 'reported' | 'estimated' | 'none'`.
- `filesChanged`, `linesAdded`, `linesRemoved`.

### 17.2 Ledger storage

`usage_buckets` table: one row per minute × run × model with all token columns and cost. Rollups (hour, day) are computed by SQL views. Retention: minute buckets for 30 days, hourly for 1 year, daily forever (configurable).

### 17.3 Ledger views (section 26.9 describes the UI)

- Totals for today, 7 days and 30 days, split by provider, model, agent definition, workspace and mission.
- Cache efficiency: `cacheRead / (input + cacheRead)`.
- Top runs by tokens and by cost.
- Approval wait time vs agent working time.
- Export to CSV and JSON.

### 17.4 Context window registry (`model_registry` table, editable in Settings → Models)

Seeded entries carry `source: 'seed'` and `verifiedAt: null`. The UI shows "unverified" until the user confirms a value or the probe or API reports one. Seed generously and mark everything:
- Claude aliases `opus`, `sonnet`, `haiku` and their current full ids as reported in `run.init`: context 200 000 by default (editable; some models and plans allow more).
- Gemini Pro-class and Flash-class models (names taken from the CLI's own model list or `run.init`): context 1 048 576 (editable).
- The user can add any model id.

When `run.init` reports a model id the registry does not know, Null adds it automatically with `context: null`. The tank then shows "window unknown — set it in Settings" instead of guessing.

### 17.5 Quota windows (`quota/windows.ts`)

- Configurable per provider: window length (Claude 5 h rolling plus 7 d rolling; Gemini 24 h fixed-reset at a configurable time) and an optional user-entered "observed limit" (in tokens or messages) for gauge scaling.
- The gauge shows used/limit when the user has set a limit (`≈`), and otherwise used vs the peak of the last 10 windows, with the label "relative".
- A rate-limit event pins the gauge to 100 % with a sodium blink and shows the parsed reset countdown.

### 17.6 Price table (`pricing` table)

Shipped **empty**. The user enters per-million-token prices per model (input, output, cache read, cache write) with a "source / date" note. Claude Code's reported `total_cost_usd` is always preferred for Claude runs. Without prices, the cost columns show "—", never 0.

---

## 18. Orchestration

### 18.1 Direct runs

`run.start` → prompt assembly → policy check of the worktree option → `RunManager.start()` → the adapter spawns → events stream. Follow-ups use `run.message` (stdin for Claude; resume or continuation for Gemini).

### 18.2 Missions

1. **Create.** The goal, workspace, planner agent (default `architect`), concurrency (default: 2 per provider, 4 total), budget, and `autoApprovePlan` (default **off**).
2. **Plan.** The planner run receives `null.preamble` + the goal + a repository summary (file tree truncated to 400 entries, README head, package manifests) + the roster of available agents (slugs, descriptions, providers) + the **plan schema** below, with `outputContract = json`. Invalid JSON or schema errors trigger one automatic repair turn with the validation errors. If the second attempt also fails, the mission fails with the errors shown.

```ts
export const MissionPlan = z.object({
  summary: z.string().max(2000),
  tasks: z.array(z.object({
    id: z.string().regex(/^T\d{1,3}$/),
    title: z.string().max(120),
    agent: z.string(),                         // slug from the roster
    instructions: z.string().max(8000),
    dependsOn: z.array(z.string()).default([]),
    worktree: z.enum(['new','readonly']).or(z.string().regex(/^inherit:T\d{1,3}$/)),
    acceptance: z.array(z.string()).min(1).max(10),
    review: z.boolean().default(true),
    estimatedTokens: z.number().int().positive().optional(),
  })).min(1).max(24),
});
```

3. **Validate.** All slugs exist, the DAG is acyclic (Kahn's algorithm), every dependency exists, `inherit:` points to an upstream task, and the summed estimate is under the budget (a warning if not).
4. **Approve.** The plan appears as a 3D patch-bay graph (section 26.7) plus a 2D editable list. The user can edit, reorder, reassign agents, or approve. `mission.plan_approved` fires.
5. **Execute.** The scheduler starts ready tasks up to the concurrency limits. Each task gets its worktree (section 20) and a run. A task's `task.context` includes the outputs (final message plus a files-changed summary) of the tasks it depends on.
6. **Review.** For tasks with `review: true`, the opposite-provider reviewer (Gemini reviews Claude, Claude reviews Gemini; configurable) receives the diff plus the acceptance criteria and returns JSON: `{ verdict: 'approve'|'changes', issues: [{ severity: 'blocker'|'major'|'minor', file, line?, message }] }`. On `changes` with blockers or majors, the task re-runs **once** with the issues appended. A second `changes` marks the task `needs_human`, raising an approval: accept anyway, retry, or reassign.
7. **Merge.** Task branches are merged into `null/mission/<id>` in topological order with `git merge --no-ff`. A conflict runs the `resolver` agent in a merge worktree. Its result requires approval, always.
8. **Test.** The workspace's `testCommand` (configured per workspace, e.g. `pnpm test`) runs in the mission worktree with a 15-minute timeout. Output goes to a blob; pass/fail goes to `mission.tests.result`.
9. **Report.** The planner (or `scribe`) writes a markdown report: what changed, tasks, reviews, tests, tokens and cost, and open issues. Null **never** pushes or opens PRs automatically. It offers "Open branch in editor", "Open in Antigravity" (station), and "Copy merge command".

### 18.3 Councils

N members run in parallel on the same prompt (read-only worktrees). The judge receives all answers and returns JSON: `{ winner: memberIndex|null, rationale, merged?: string, scores: [{ member, correctness, completeness, clarity }] }`. In 3D, the members' pods dock in adjacent bays, and the judge's pod docks in the bay facing them, with tethers from each member to the judge.

### 18.4 Schedules

A cron expression (croner) with a timezone (default Asia/Kolkata, editable), a target (mission template or council template), `maxRuntime` and `skipIfRunning`. Schedules only fire while the core is running. Missed fires are listed on next start but never auto-run.

### 18.5 Concurrency and fairness

Global `maxLiveRuns`, per-provider limits, and a per-mission limit. The queue is FIFO within priority (`interactive` > `mission` > `schedule`). Pods in the `queued` state wait on the rack with a sweeping LED.

### 18.6 Fallback and retries

On `rate_limited`: if the agent has a fallback whose `on` includes `rate_limited`, the core starts the fallback agent with the same task and context, plus a note that it is taking over. Otherwise the run waits until `resetAt` (if known and less than 6 h away; otherwise it fails with `RATE_LIMITED`). On `crashed`: one automatic retry if no file changes happened yet; otherwise the run fails.

---

## 19. Policy and approvals

### 19.1 Policy evaluation (`policy/policy.ts`)

`evaluate({ agent, run, tool, input }) → { decision: 'allow'|'ask'|'deny', reason, risk: 'low'|'medium'|'high' }`

The rules, in order:
1. A deny-list match (agent `tools.deny`, `commandDeny` regexes, global deny) → **deny**.
2. A path outside `pathScope` (resolved with realpath; symlinks are checked) → **deny**.
3. Mode `read_only` and a write or shell tool → **deny**. Mode `plan` → deny everything except read tools.
4. An allow-list match (`tools.allow`, `commandAllow`) → **allow**.
5. Mode `auto_edit` and a file write inside the worktree → **allow**.
6. A remembered decision (`remember: run|agent`) that matches the tool and normalized input → that decision.
7. Otherwise → **ask**.

Risk classification: read tools are low; writes inside the worktree are medium; shell is medium, and **high** if it matches network or destructive patterns (`curl`, `wget`, `ssh`, `scp`, `rm -r`, `chmod`, `sudo`, package installs, `git push`, `docker`); MCP tools from third-party servers are medium.

### 19.2 Approval flow

1. The core creates an `approval` row (`expiresAt` = now + `approvalTimeoutSec`, default 600 s) and emits `approval.requested` with a **preview**: the tool name, a pretty-printed input (truncated to 2 KB, full text as a blob), the agent, the run, the risk and the policy reason.
2. The desktop shows a toast, the sodium chime, the pod turning amber, and the Approvals panel. Mobile gets the event in the foreground, or an Expo push in the background: title "Approval needed", body `<agent name> wants to run <tool>`, **no command text in the push body** (pushes go through third parties).
3. First valid `approval.resolve` wins; later ones get `ALREADY_RESOLVED`. High-risk approvals from mobile need a biometric check (`expo-local-authentication`) before signing.
4. On timeout: **deny**, emit `approval.expired`, and tell the agent "Approval timed out; human unavailable".
5. "Remember" options: `once`, `for this run`, `for this agent (this tool + exact command)`. Remembered rules are listed and revocable in Settings → Policy.

---

## 20. Git worktrees (`git/worktrees.ts`)

- Workspace prerequisites: a git repo with a clean-enough state. Uncommitted changes are allowed, but missions branch from `HEAD` and warn that uncommitted changes are not included.
- Create: `git worktree add <repo>/.null/worktrees/<missionId>/<taskId> -b null/<missionId>/<taskId> <baseRef>`. Add `.null/` to `.git/info/exclude`.
- Read-only tasks share the mission's base worktree, and policy denies writes.
- `inherit:Tn` reuses Tn's worktree after Tn has completed.
- Diffs: `git diff --numstat` and `git diff` against the base, stored as blobs and shown in the Diff viewer.
- Cleanup: on mission completion the worktrees are kept for 7 days (configurable), then removed with `git worktree remove --force` and `git branch -D` (only `null/*` branches, never others). There is a manual "Clean now" button.
- Windows: handle long paths (`core.longpaths true` within worktrees) and file locks with retries.

---

## 21. Cryptography and pairing (`packages/crypto`)

### 21.1 Keys

| Key | Type | Where | Purpose |
|---|---|---|---|
| Core identity | Ed25519 (signing) + X25519 (box) | Desktop safeStorage | Signs frames; receives sealed device messages |
| Device identity | Ed25519 + X25519 | Mobile SecureStore | Signs commands |
| Vault Key | 32-byte symmetric | Core plus each paired device (delivered sealed) | XChaCha20-Poly1305 AEAD for frames, commands and blobs |
| Vault Key epoch | integer | Everywhere | Rotation counter |

### 21.2 Pairing flow

1. Desktop (logged in to Supabase) → Devices → "Pair a phone" → the core creates a `pairing_sessions` row: `{ id, user_id, core_id, core_sign_pk, core_box_pk, secret_hash = sha256(pairSecret), expires_at = now + 5 min }`. It shows a QR containing `null://pair?sid=<id>&cs=<core_sign_pk>&cb=<core_box_pk>&ps=<pairSecret b64url>`.
2. The phone (logged in as the **same** Supabase user; RLS enforces this) scans with expo-camera and generates its device keys. It inserts a `pairing_responses` row with `{ session_id, device_sign_pk, device_box_pk, device_name, platform, proof = HMAC-SHA256(pairSecret, device_sign_pk ‖ device_box_pk) }`.
3. The core (subscribed through Realtime and polling every 2 s as a fallback) verifies the proof and the expiry, then computes a **short authentication string**: `SAS = first 6 digits of BLAKE2b(core_sign_pk ‖ device_sign_pk ‖ pairSecret)`. Both screens show the SAS, and the user confirms on the **desktop** that they match.
4. The core inserts a `devices` row (capabilities as in section 16), seals the Vault Key to `device_box_pk` (`crypto_box_seal`), and writes it to `device_keys` (`{ device_id, epoch, sealed_vault_key }`). It deletes the pairing rows.
5. The phone downloads and unseals the Vault Key, stores it in SecureStore, joins the channel and requests a snapshot.

### 21.3 Revocation and rotation

Revoking a device marks it revoked, generates a new Vault Key (`epoch+1`), re-seals it to the remaining devices, and broadcasts `device.revoked` (encrypted under the new key). Old-epoch frames stay readable only by devices holding the old key, and `event_frames` older than the rotation are purged on rotation by default (configurable). The vault key also rotates automatically every 30 days.

### 21.4 Frame format

```
frame = {
  v: 1, coreId, epoch, seqFrom, seqTo, nonce: 24 bytes (random),
  ct: XChaCha20-Poly1305(key = vaultKey[epoch], nonce, plaintext = gzip(JSON(events[])), ad = utf8(`${coreId}|${epoch}|${seqFrom}|${seqTo}`)),
  sig: Ed25519(core_sign_sk, nonce ‖ ct ‖ ad)
}
```

Clients verify the signature with `core_sign_pk` (pinned at pairing) **before** decrypting. Commands use the same AEAD under the vault key, plus a device Ed25519 signature over the canonical envelope.

### 21.5 Libraries and equivalence

`packages/crypto` exposes the same API on node (libsodium-wrappers-sumo), web/renderer (the same) and RN (react-native-libsodium). Cross-platform test vectors in `packages/crypto/test/vectors.json` must pass on every platform.

---

## 22. Supabase schema (`supabase/migrations/0001_init.sql` and onwards)

Write full SQL migrations, including RLS on **every** table and indexes. Outline:

```sql
-- Extensions
create extension if not exists pg_cron;

-- Cores: one per desktop install
create table public.cores (
  id uuid primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null,
  sign_pk text not null,
  box_pk text not null,
  platform text not null,
  app_version text not null,
  last_seen_at timestamptz,
  created_at timestamptz not null default now()
);

create table public.devices (
  id uuid primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  core_id uuid not null references public.cores(id) on delete cascade,
  name text not null,
  platform text not null check (platform in ('ios','android','desktop','web')),
  sign_pk text not null,
  box_pk text not null,
  capabilities text[] not null default array['observe','operate','approve','configure'],
  push_token text,                  -- Expo push token (not secret, still RLS-protected)
  paired_at timestamptz not null default now(),
  revoked_at timestamptz,
  last_seen_at timestamptz
);

create table public.device_keys (
  device_id uuid references public.devices(id) on delete cascade,
  epoch int not null,
  sealed_vault_key text not null,
  user_id uuid not null references auth.users(id) on delete cascade,
  primary key (device_id, epoch)
);

create table public.pairing_sessions (
  id uuid primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  core_id uuid not null references public.cores(id) on delete cascade,
  core_sign_pk text not null,
  core_box_pk text not null,
  secret_hash text not null,
  expires_at timestamptz not null
);

create table public.pairing_responses (
  session_id uuid primary key references public.pairing_sessions(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  device_sign_pk text not null,
  device_box_pk text not null,
  device_name text not null,
  platform text not null,
  proof text not null,
  created_at timestamptz not null default now()
);

create table public.event_frames (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  core_id uuid not null references public.cores(id) on delete cascade,
  epoch int not null,
  seq_from bigint not null,
  seq_to bigint not null,
  frame text not null,               -- base64 of the signed, encrypted frame
  kind text not null default 'events' check (kind in ('events','snapshot')),
  created_at timestamptz not null default now()
);
create index on public.event_frames (core_id, seq_to);

create table public.command_inbox (  -- durable queue for commands sent while the core is offline
  id uuid primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  core_id uuid not null references public.cores(id) on delete cascade,
  device_id uuid not null references public.devices(id) on delete cascade,
  envelope text not null,            -- encrypted and signed
  created_at timestamptz not null default now(),
  consumed_at timestamptz
);

-- RLS: enable on all tables; owner-only policies (auth.uid() = user_id) for select/insert/update/delete as appropriate.
-- devices: update limited to name, push_token and last_seen_at by the device owner; revoked_at only via a security definer RPC called by the core.
-- pairing_sessions: select by the owner; delete by the owner.
-- event_frames: insert only when core_id belongs to auth.uid(); select by the owner.

-- Realtime authorization for private channels
alter table realtime.messages enable row level security;
create policy "own topic read" on realtime.messages for select to authenticated
  using ( realtime.topic() = 'null:' || auth.uid()::text );
create policy "own topic write" on realtime.messages for insert to authenticated
  with check ( realtime.topic() = 'null:' || auth.uid()::text );

-- Retention
select cron.schedule('null-frames-ttl', '17 * * * *',
  $$ delete from public.event_frames where created_at < now() - interval '7 days' $$);
select cron.schedule('null-pairing-ttl', '*/5 * * * *',
  $$ delete from public.pairing_sessions where expires_at < now() $$);
select cron.schedule('null-inbox-ttl', '23 * * * *',
  $$ delete from public.command_inbox where created_at < now() - interval '1 day' $$);
```

Also write `supabase/tests/rls.test.sql` (pgTAP), or a vitest suite against a local Supabase, proving that user A cannot read or write user B's rows or topic.

**Never** put the `service_role` key in any app. The core authenticates as the user (a refresh token kept in safeStorage). Only the publishable/anon key ships in the apps.

---

## 23. Relay (`packages/relay`)

- `joinChannel(userId)` → `supabase.channel('null:'+userId, { config: { private: true, broadcast: { self: false, ack: true } } })`.
- **Core side:** `publishFrame(frame)` broadcasts the event `f` with the frame, and **also inserts** it into `event_frames` (a batched insert every 1 s) so offline clients can catch up. Broadcast payloads stay under 64 KB; larger payloads are split into parts `{partId, idx, total}` and reassembled.
- **Client side:** on join, read `cores.last_seen_at`, fetch the latest snapshot frame plus the frames with `seq_to > snapshot.seq` from `event_frames` (paged at 200), apply them, then switch to live broadcast. Detect gaps (`seqFrom != lastSeq+1`) and refill from the table.
- **Commands:** the client broadcasts the event `c` (encrypted envelope). If the core has not acked within 3 s (presence shows it offline), the client inserts into `command_inbox`. On startup and on reconnect, the core drains the inbox, and every queued command needs on-device re-confirmation before it executes (section 4.7).
- **Presence:** the core tracks `{ role:'core', coreId }` and devices track `{ role:'device', deviceId }`, which drives the "Core online", "Phone connected" and similar indicators.
- **Backoff:** reconnect with jittered exponential backoff (0.5 s → 30 s). Show the state in `relay.status`.
- **Budget:** respect Supabase Realtime message rate limits for the user's plan. The publisher coalesces harder (up to 500 ms frames) under pressure, and never drops approvals, states or final messages (they have priority lanes).


---

## 24. Null Desktop (`apps/desktop`)

### 24.1 Process model

- **Main:** lifecycle, single-instance lock, `BrowserWindow`s, tray, global shortcuts, deep links, auth, safeStorage, auto-update, and spawning the core with `utilityProcess.fork(corePath, [], { serviceName: 'null-core', stdio: 'pipe' })`.
- **Core:** `packages/core` running in the utility process. It talks to the main process via `process.parentPort`, and to the renderer through a `MessageChannelMain` port pair handed over by the main process (no TCP ports are opened).
- **Renderer:** React app; receives events and sends commands over the port. Commands from the local renderer are signed by a local device key created on first run (the desktop is just another device, with full capabilities).
- **Crash handling:** if the core exits unexpectedly, the main process restarts it up to 3 times in 2 minutes (with backoff), then shows a fatal panel with the last 200 log lines and "Restart core" / "Open logs". Runs that were live are marked `failed` with `CORE_CRASHED` on restart, and their child processes are killed through a persisted PID registry.

### 24.2 Window and chrome

- Frameless window with a custom 36 px titlebar (macOS traffic lights inset at x = 14, y = 12; Windows and Linux custom controls), with the drag region on the titlebar.
- Minimum size 1100×700. Bounds, maximized state and display are remembered.
- Background `#050506` set **before** first paint (no white flash).
- **Focus mode** (F11 or ⌘⇧F): fullscreen Vault, overlay auto-hides after 3 s idle, and reappears on mouse move.
- Multi-window: "Pop out" for the Inspector, Ledger and Diffs (separate windows sharing the same port broadcast).

### 24.3 Tray and menu bar

- Tray icon (monochrome template image on macOS) showing a badge for pending approvals; a sodium dot when any approval is pending, red when any run has failed in the last 10 minutes.
- Menu: live runs (with status and tokens), "Approvals (n)", "Pause all", "Resume all", "Open Null", "Pair a phone", "Quit Null (stops agents)".
- Closing the window keeps Null running in the tray (with a first-time notification explaining this).

### 24.4 Shortcuts

| Shortcut | Action |
|---|---|
| `⌘/Ctrl+Shift+N` (global) | Show or hide Null |
| `⌘/Ctrl+K` | Command palette |
| `⌘/Ctrl+Enter` | Send / Start |
| `A` / `D` (on an approval) | Allow / Deny |
| `1`–`9` | Jump the camera to bay n |
| `G` then `O`/`A`/`B`/`F`/`M`/`T` | Camera to overview / armory / board / forge / meters / table |
| `I` | Open the Inspector for the focused run |
| `Esc` | Back / close panel |
| `.` | Interrupt the focused run (confirms) |
| `⌘/Ctrl+,` | Settings |

### 24.5 Auth

- Supabase Auth with **magic link** and **GitHub OAuth**, using PKCE through the system browser. The callback is `null://auth/callback`, a registered protocol handled by the single-instance lock.
- The refresh token is stored with safeStorage. The session is shared from the main process to the core over the parent port; the renderer never sees tokens.
- Null works **fully offline and without an account** for local-only use (no mobile). The account is needed only for pairing and sync. The UI makes this clear on first run.

### 24.6 Security hardening (Electron)

`contextIsolation: true`, `sandbox: true`, `nodeIntegration: false`, `webSecurity: true`, no `remote` module. A strict CSP (`default-src 'self'; img-src 'self' data: blob:; connect-src 'self' https://*.supabase.co wss://*.supabase.co; script-src 'self'; style-src 'self' 'unsafe-inline'; worker-src 'self' blob:`). Block `will-navigate` and `new-window` to anything external (external links open in the system browser after an allow-list check). Validate every IPC message's sender frame and schema. Turn off unneeded Electron fuses (RunAsNode off for the app binary, cookie encryption on, ASAR integrity on). Load no remote content in the renderer.

### 24.7 Notifications

Native notifications for approvals (with Allow and Deny buttons on macOS, where supported), mission completed or failed, rate limits, and core crash. Clicking one focuses the relevant view.

### 24.8 Packaging and updates

electron-builder targets: macOS universal DMG (hardened runtime; notarization configured via env vars, with instructions in the README), Windows NSIS (code signing optional via env), Linux AppImage and deb. Auto-update via `electron-updater` from GitHub Releases, with a "Restart to update" toast, never mid-run unless the user confirms. Native modules (better-sqlite3) are rebuilt with `@electron/rebuild` as a postinstall step.

### 24.9 Headless core (`null-core`)

`pnpm --filter @null/core start:headless` or `npx null-core --data-dir ~/.null --login`: the same engine without Electron, for running on an always-on machine. It uses the OS keychain via `@napi-rs/keyring` when available, and otherwise an encrypted key file protected by a passphrase entered at start. Pairing prints the QR in the terminal (`qrcode-terminal`) and the SAS. The README warns about vendor terms (section 3.3).

---

## 25. Null Mobile (`apps/mobile`)

### 25.1 Platform setup

Expo latest SDK, expo-router, TypeScript strict, an **EAS development build** (required for react-native-libsodium and DOM components with WebGL performance). Bundle id `com.null.app` (placeholder, configurable). iOS 16+, Android 10+.

### 25.2 Navigation

- `(auth)`: sign in (magic link deep link `null://auth/callback`, GitHub OAuth via `expo-auth-session`).
- `pair`: QR scanner, SAS display, success.
- `(tabs)`: **Vault**, **Missions**, **Agents**, **Ledger**, **Approvals** (badge), **Settings**.
- Stack routes: `agent/[runId]`, `inspector/[runId]`, `mission/[id]`, `forge/[agentId]`, `diff/[taskId]`, `council/[id]`, `schedule/[id]`.

### 25.3 Vault on mobile

- `components/VaultDom.tsx` uses the `'use dom'` directive and renders `<VaultScene tier={mobileTier} … />` from `packages/scene`. It receives state through DOM-component props (a serialized snapshot every 250 ms) and receives high-frequency values through a lightweight message channel (DOM component function props / postMessage), feeding the scene's transient store.
- Native gestures: single tap selects a pod (raycast inside the DOM component; the selection is reported back to native) and opens a **bottom sheet** (@gorhom/bottom-sheet) with the run summary, a live transcript tail, tokens, the context tank %, and actions. Pinch zooms (clamped). Two-finger drag orbits (clamped). Double tap returns to overview.
- A native 2D HUD over the DOM view: top capsule (core online/offline, total tokens today, live runs), approval banner, and floating "New" action (run, mission, council, agent).
- **Performance guard:** the DOM scene reports fps every second. Below 24 fps for 5 s, it steps down a tier (section 28). At the lowest tier and still under 24 fps, the app switches to **Schematic** (a native 2D rendition of the vault: a top-down ring of bays drawn with react-native-skia, the same status vocabulary and the same interactions), with a toast "3D paused to keep things smooth — tap to retry". The user can force either mode in Settings.

### 25.4 Approvals on mobile

- A full-screen card per approval: agent pod render (a static 3D thumbnail rendered by the DOM scene to a data URL, cached per agent version), tool, syntax-highlighted input, risk badge, the policy reason, a countdown, and **Allow** / **Deny** / **Edit & allow**.
- High risk → Face ID / fingerprint before signing.
- Haptics: `notificationAsync(Warning)` on arrival, `impactAsync(Medium)` on allow, `notificationAsync(Error)` on deny.
- An actionable push notification category `APPROVAL` with Allow and Deny actions. Allow from the push **opens the app** to authenticate and sign; there are no silent approvals from the lock screen. Deny may execute from the push without opening the app (low harm).

### 25.5 Other mobile screens

- **Missions:** a list with status, a progress ring, tokens; a detail view with a compact DAG (Skia), task list, reviews, the report (markdown) and test results; actions to cancel, retry a task, or approve the plan.
- **Agents:** the Armory as a grid of pod thumbnails; tap to see definition details and versions; **Forge** to create or edit with the full schema (section 12.1), using grouped sections, live validation and a "Preview prompt" that shows the assembly.
- **Ledger:** cards for today / 7 d / 30 d; charts (tokens over time stacked by provider, by agent, cache efficiency); top runs.
- **Inspector:** the same content as desktop (section 26.8) in a vertical timeline, with "raw JSON" toggles and blob fetch on demand.
- **Diff:** file list, then unified diff with syntax highlighting (lazy-loaded).
- **Settings:** account, paired core info, device capabilities (read-only), notifications, sound, haptics, 3D quality, theme intensity (bloom/grain sliders), biometric lock on app open (default on), clear cache, sign out (which wipes keys).

### 25.6 Offline and background

- Last snapshot plus events are cached in SQLite (`expo-sqlite`), encrypted with a key derived from the Vault Key, so the app opens instantly and shows "as of <time>".
- On resume: request a snapshot delta (`snapshot.get sinceSeq`) and replay.
- Background: none beyond push. The push token is registered in `devices.push_token`.

### 25.7 Push sending (core → Expo)

The core calls the Expo Push API (`https://exp.host/--/api/v2/push/send`) with the device tokens. Bodies are **generic** (agent name, tool name, mission name) and never contain prompts, commands, file contents or outputs. The user can turn on "Private notifications", which also removes agent and mission names. Receipts are checked, and invalid tokens are cleared.

---

## 26. The Vault and every screen (`packages/scene`, `packages/ui`, the apps' screens)

### 26.1 Scene graph (top level)

```tsx
<Canvas
  gl={{ antialias: false, powerPreference: 'high-performance', alpha: false, stencil: false }}
  dpr={tier.dpr}
  camera={{ fov: 38, near: 0.1, far: 120, position: [0, 3.2, 14] }}
  flat={false} linear={false}
  onCreated={({ gl }) => { gl.toneMapping = THREE.NoToneMapping; /* tone mapping in post */ gl.outputColorSpace = THREE.SRGBColorSpace; }}
>
  <color attach="background" args={['#050506']} />
  <fogExp2 attach="fog" args={['#050506', 0.035]} />
  <PerformanceMonitor onDecline={stepDown} onIncline={stepUp} flipflops={3} onFallback={toLowest} />
  <AdaptiveDpr pixelated={false} />
  <Suspense fallback={<VaultLoader />}>
    <VaultEnvironment />        {/* HDRI + Lightformers */}
    <VaultArchitecture />       {/* walls, ribs, ceiling ring, floor, dais */}
    <NullCore />
    <DockRing />                {/* 12 bays; renders pods for live runs */}
    <Armory />                  {/* wall racks with dormant agent definitions */}
    <TetherLayer />             {/* parent → child cables with pulses */}
    <ContextTanks />
    <SolariBoard />
    <QuotaMeters />
    <MissionTable />            {/* patch-bay DAG */}
    <Fabricator />              {/* agent creation station */}
    <AntigravityStation />      {/* IDE station console, if installed */}
    <Atmosphere />              {/* volumetrics, dust */}
    <CameraRig />
    <Effects />                 {/* post-processing per tier */}
  </Suspense>
  <SceneAudio />
</Canvas>
```

### 26.2 Layout (world units = metres, y up; the core is at the origin, elevated)

| Element | Position and size |
|---|---|
| Chamber | Cylinder radius 11, height 8, floor at y = 0 |
| Ribs | 24 vertical concrete ribs, every 15°, 0.4 deep × 0.6 wide |
| Ceiling ring | Torus radius 6, tube 0.06, at y = 7.6 |
| Dais | Disc radius 6.2, height 0.25, chamfered edge, terrazzo top |
| Null Core | Sphere radius 0.9 at y = 2.4, slowly bobbing ±0.03 over 6 s |
| Docking bays | 12 around the dais, radius 4.2, every 30°, starting at −90° (front) |
| Satellite cradles | 3 per bay, at offsets of radius 0.9 around the bay, outward-facing, for sub-pods (extra sub-pods stack vertically on a mast, up to 6) |
| Context tanks | One per bay, at +18° tangent offset, radius 4.9 |
| Armory | East and west walls, 2 racks × 4 rows × 6 slots = 48 slots, from y = 0.8 to 4.2 |
| Solari board | North wall, 6.4 × 2.4, centre y = 4.8 |
| Quota meters | Under the board, 3 meters, each 0.7 × 0.5 |
| Mission table | South-west, a 2.4 × 1.4 table at y = 0.95 |
| Fabricator | South-east workbench with a 3-joint arm |
| Antigravity station | West wall, a console desk with a slim monitor (shows the station status as an emissive screen texture) |
| Ceiling rail | A circular titanium rail at radius 4.2, y = 7.0; pods travel along it from the Armory to their bay |

### 26.3 Null Core (`NullCore.tsx`, `shaders/singularity.glsl`)

- **Shell:** an icosphere (detail 6 desktop, 4 mobile) with `blackGlassCore` (`MeshTransmissionMaterial`, samples: ultra 10, high 6, medium 4, mobile 3, low → falls back to `MeshPhysicalMaterial`). Optional subtle surface fingerprints on ultra.
- **Interior:** a back-face sphere radius 0.82 with a raymarched volumetric shader:
  - 3D fbm noise (4 octaves desktop, 2 on mobile), domain-warped and rotating over time.
  - Steps: ultra 48, high 32, medium 20, mobile 12, low 8.
  - Uniforms: `uTime`, `uThroughput` (total tokens/sec across all runs, log-scaled 0..1), `uActive` (live runs / 12), `uApproval` (0..1, any pending approval: sodium tint swirls in), `uError` (a decaying pulse on any failure: red flash), `uProviderMix` (vec3 weights of Claude / Gemini / other throughput → colour blend of ember / glacier / ion).
  - At zero activity: a faint, slow, grey-blue smoke. At high activity: a bright, fast, turbulent storm with a white-hot centre.
- **Accretion ring:** an InstancedMesh of particles (ultra 4 000, high 2 500, medium 1 500, mobile 600, low 300) on a tilted disc around the core. Orbital speed ∝ throughput. Colour per particle comes from the provider mix. Additive blending, with depthWrite off.
- **Event pulses:** on each `run.message`, `run.tool.call` or `mcp.call`, a bright streak travels from the core to the run's pod along a curved path (a pooled TubeGeometry with a moving shader window; max 64 concurrent).
- **Hover:** a tooltip with system totals: live runs, tokens/sec, tokens today, pending approvals. **Click:** camera to the `core` shot, plus the Core panel (health, CPU/RSS, queue, relay status, providers).

### 26.4 Agent pods (`AgentPod.tsx`)

- **Geometry:** a hexagonal prism 0.42 tall × 0.36 across flats, chamfered (ExtrudeGeometry with bevel, segments 3), built procedurally. Front window: an inset rounded rectangle cut-out with a separate glass mesh. Top: a vent grille (normal map). Bottom: a connector collar (titanium) with 3 locking lugs that rotate 30° when docked. Engraved glyph (`appearance.glyph`) on the back as a decal.
- **Shell material** by `appearance.shell`; the provider determines the filament colour unless `accentOverride` is set.
- **Filament:** a TubeGeometry along a helix (3 turns, radius 0.06, height 0.24) inside the window, with the `filament` shader. Emissive intensity = `0.6 + 3.4 * tpsNorm`; flicker frequency ∝ tokens/sec; colour shifts toward white at high throughput. In `tool` state, a scanning band moves along the helix. In `awaiting_approval`, the filament dims to 30 % and the LEDs carry the signal.
- **LED strip:** 16 tiny LEDs along the front vertical edges (InstancedMesh), driven by a per-state pattern function `(t, i) → intensity` from `packages/protocol/src/status.ts`.
- **Nameplate:** a 0.30 × 0.06 OLED panel under the window. Line 1: `NAME` (uppercase, Geist Mono, tracking +0.08em). Line 2 cycles every 3 s through: model, tokens (`12.4k ↑ / 3.1k ↓`), tps, progress message, or the rate-limit countdown. Text is emissive xenon at 0.8 intensity.
- **Docking animation:** queued pods hang on the rail above the Armory → on `run.starting` they travel along the ceiling rail (arc-length parameterized; speed eases in and out) → descend 2.6 m into the bay (spring) → lugs rotate → bay floor ring lights up in the provider colour → clunk sound. On completion they lift and return to their rack slot. Failed pods stay docked with a red state until the user dismisses them (or 10 minutes pass).
- **Interaction:** hover lifts the pod 1 cm and brightens the nameplate. Click selects it (camera to `bay:<n>`) and opens the Agent panel (section 26.8). Right-click (desktop) or long-press (mobile) opens a context menu: Inspector, Interrupt, Cancel, Message, Open worktree, Open in Antigravity, Copy run id.
- **LOD:** below 18 px of screen height, swap to a low-poly version without the glass interior (emissive-only window).

### 26.5 Sub-pods and tethers (`SubPod.tsx`, `TetherLayer.tsx`)

- Sub-pods are the same component at scale 0.6, docking in the parent bay's satellite cradles (3) and then on a mast. Native Claude sub-agents get a small "N" engraving; Null delegations get a "Δ" engraving. A cross-provider delegation shows the child's provider colour, so it is visibly different from the parent.
- Grandchildren (depth 2+) dock on their parent's satellite as a tiny stack, and the depth is shown on the nameplate as `↳↳`.
- **Tethers:** a CatmullRomCurve3 from the parent's connector collar to the child's collar, with 2 control points that sag (catenary approximation `sag = 0.12 * distance`), recomputed only when the endpoints move. TubeGeometry (radius 0.012, 64 segments, 8 radial) with `copperBraid`. A pulse shader adds up to 8 travelling Gaussian bright spots (array uniform), with the direction showing who is talking (parent → child for delegation messages and child → parent for results).
- On child completion, the tether retracts into the parent collar over 0.8 s.

### 26.6 Context tanks (`ContextTank.tsx`, `shaders/liquid.glsl`)

- A glass cylinder 0.5 tall × 0.16 radius (`labGlass`) with titanium end caps and 4 etched graduation rings (25/50/75/100 %) as a decal texture.
- Liquid: an inner cylinder with a vertex shader that clips at the fill height, a meniscus curve (a raised edge where the liquid meets the glass), and surface wobble from a damped spring driven by fill changes (`wobbleX`, `wobbleZ`). The fragment shader adds a fresnel rim, a depth-based colour gradient (darker at the bottom), and slowly rising bubbles in proportion to tokens/sec.
- Colour: the provider accent below 80 %, sodium at 80–95 %, signal red above 95 %. When the context is compacted (Claude's `PreCompact` hook, or a context drop of over 30 %), the liquid drains with a gurgle sound and a "COMPACTED" decal flashes.
- Label: a small OLED plate showing `128k / 200k · 64%`, or "window unknown" (section 17.4).

### 26.7 Mission table (`MissionTable.tsx`)

- A black lacquered table with a grid of brass jacks. The mission DAG is laid out with **elkjs** (layered, left-to-right), and positions are mapped onto the table surface.
- Each task is a small machined block (6 × 4 × 2 cm) with an LED in its state colour and a tiny engraved task id; dependencies are short patch cables (the same tether component, thinner).
- Review results show as a small flag on the block (green or amber). Merge progress shows as a light travelling along the edges into a "MERGE" block, then "TEST", then "REPORT".
- Clicking a block opens the Task panel. The table shows the **focused mission**; a mission switcher sits in the overlay.
- During planning, the blocks appear one by one, as if placed by hand (with a small drop animation) when `mission.plan_ready` arrives.

### 26.8 Panels shown with pods (2D overlay, `packages/ui`)

**Agent panel (right inspector, 420 px desktop / bottom sheet mobile):**
- Header: name, provider badge, model (as reported by `run.init`), state pill, elapsed time, run id (copy), parent link.
- Live meters: tokens in/out/cache read/cache write (tabular), context bar with the window, tps sparkline (60 s), TTFT, turns, tool calls (errors), approval wait time, cost (with basis).
- Live transcript tail: streaming assistant text with a typing caret; tool calls as collapsible rows (name, input summary, duration, result status).
- Sub-agents: a tree of children (native and Null), with state and tokens.
- Files: changed files with +/- counts; click for the diff.
- Actions: Message (an input bar when multi-turn is supported), Interrupt, Cancel, Inspector, Open worktree, Open in Antigravity.

**Prompt Inspector (full screen, or a pop-out window):**
- Left: a timeline of turns (user/system/assistant/tool), each with timestamp, tokens and latency.
- Centre: the selected turn's content:
  - For the first turn: **Prompt Assembly**, showing every part from section 12.4 with its tag, source, byte size and `≈` tokens, in order, exactly as sent. A "Copy as sent" button. A "Hidden vendor system prompt: not observable" row, greyed out, as a reminder.
  - `run.init` details: CLI version, model, tools list, MCP servers and their status, permission mode, cwd, flags used (the exact argv, with secrets redacted).
  - Assistant blocks: text, thinking (if the provider exposes it, labelled "thinking (as reported)"), tool_use with pretty JSON input.
  - Tool results: content (truncated, with "Load full" fetching the blob), error flag, duration.
  - Approvals: who resolved them, when, the decision, any edits (shown as a diff of the input).
  - Usage for that turn and cumulative.
- Right: the **Raw** pane, with the original NDJSON lines for the selected turn, syntax-highlighted and searchable.
- Global search across all turns (text, tool names, file paths). Filters: show/hide thinking, tool results, deltas.
- "Context growth" chart: context.used per turn, with compaction markers.
- Export the run as JSON (events + blobs) or Markdown (readable transcript).

### 26.9 Ledger screen

Top cards: tokens today, 7 d and 30 d (with deltas vs the previous period); API-equivalent cost (Claude, reported); estimated cost (others, with the price basis); cache efficiency; runs; approvals and median approval latency.
Charts (visx, styled per section 6.10): a stacked area of tokens over time by provider (zoomable brush), a horizontal bar of tokens by agent, a cache-efficiency line, and a heatmap of usage by hour of day × weekday.
Tables: the top 20 runs (sortable), per-model totals, per-workspace totals.
Filters: date range, provider, agent, workspace, mission, include sim (off by default).
Export CSV and JSON.
The 3D counterpart is the quota meters plus the Solari board totals row.

### 26.10 Solari board (`SolariBoard.tsx`)

- 14 rows × 40 columns of flaps. Each flap is two half-quads (top and bottom) plus a falling flap quad, instanced (14 × 40 × 3 = 1 680 instances), with UVs into the glyph atlas.
- Content (refreshed from state at most every 2 s):
  - Row 1: `NULL   LIVE 04   QUEUE 01   APPROVALS 02   14:32 IST`
  - Rows 2–12: one line per live or recent run or mission: `BUILDER     T3 AUTH FORM      TOOL    41.2K  ` (name, task, state, tokens)
  - Row 13: `TODAY  CLAUDE 1.24M  GEMINI 880K  API 0  `
  - Row 14: a scrolling ticker of the latest events
- Flip animation: each character cycles through the glyph order until it reaches the target (max 12 steps), with columns staggered. Audio clicks are rate-limited (max 30/s, randomized pitch).
- Reduced motion: characters change instantly.

### 26.11 Quota meters (`QuotaMeters.tsx`)

Three VU-style meters (Claude window, Gemini window, total tokens per hour), each with:
- A cream-backlit dial face (canvas-generated texture with tick marks and labels in Geist Mono), with a curved scale from 0 to the limit (or "relative").
- A black needle with spring physics (section 6.7) and a red counterweight.
- A smoked glass cover with reflections.
- An `≈` engraving when estimated.
- A sodium "LIMIT" lamp that lights up on rate limit, with the reset countdown shown on a small 7-segment display (emissive) under each meter.
- Click: Quota panel (windows, history, settings).

### 26.12 Armory (`Armory.tsx`)

- Two wall racks of anodized steel shelving with 48 numbered slots. Each saved agent definition sits in its slot as a dormant pod (LEDs off, nameplate dim at 15 %). Empty slots show a faint stencilled number.
- Hover wakes the pod (LEDs at 20 %, nameplate at 60 %) and shows a tooltip: name, provider, model, description, number of runs, total tokens.
- Click: the Agent Definition panel (details, versions, "Run", "Edit in Forge", "Duplicate", "Delete").
- A running agent's slot shows an empty cradle with an amber "OUT" tag while its pod is docked.

### 26.13 Fabricator (`Fabricator.tsx`) and Agent Forge (2D form)

- The Forge form opens next to the 3D workbench. As the user edits, the pod on the bench updates live: shell finish, accent colour, glyph and name on the nameplate.
- On **Save**: a 2.5 s assembly sequence. The arm picks up the shell, places the filament, closes the window, and engraves the glyph (a sparkle particle burst and a laser line). The pod then rides the rail to its Armory slot.
- Form sections (desktop and mobile share the schema; layouts differ):
  1. Identity: name, slug (auto from the name, editable), description, tags.
  2. Brain: provider (only providers with `headless = true` are selectable; Antigravity is shown disabled with the reason when not headless), model (from the registry, with the context window shown), fallback agent and triggers.
  3. Instructions: a system prompt editor (Monaco on desktop with markdown highlighting; plain on mobile), an output contract (free or JSON plus a JSON Schema editor with validation), and "Preview assembled prompt".
  4. Tools: allow/deny chips with groups (@read, @write, @shell, @web), Null tools checkboxes, extra MCP servers (command, args, secret refs).
  5. Permissions: mode, path scope, command allow/deny regex list with a live tester ("Try a command: `npm test` → allow"), and the unsafe toggle (double confirmation; red).
  6. Limits: max turns, timeout, max tokens, max cost, inheritance.
  7. Sub-agents: a roster picker (from existing agents, showing their providers), mode (native/null/both), max depth, max fan-out, allow inline. A small 3D preview shows the satellite arrangement.
  8. Appearance: shell finish, accent override, glyph, rack slot.
  9. Versions: history, diff, restore.
- Validation errors appear inline, with a summary at the top. Saving is disabled until the form is valid.
- **"Create from description":** the user types "an agent that reviews TypeScript for security issues", and Null runs the `architect` template (or an API model if configured) with a JSON output contract matching `AgentDefinition` (minus ids). The result pre-fills the form, nothing is saved until the user reviews it, and the Inspector shows that run.

### 26.14 Camera rig (`CameraRig.tsx`)

The named shots are defined as `{ position, target, fov }` presets:
- `overview`: pos (0, 5.5, 13.5), target (0, 1.6, 0), fov 38
- `core`: pos (0, 2.9, 3.6), target (0, 2.4, 0), fov 30
- `bay:<n>`: computed; 1.6 m in front of and 0.5 m above the bay, looking at the pod centre, fov 28
- `armory`: pos (±6.5, 2.6, 2), facing the wall, fov 40
- `board`: pos (0, 4.4, -4.5), facing north, fov 34
- `meters`: pos (0, 3.4, -7.2), fov 26
- `table`: above the table at 55°, fov 32
- `forge`: in front of the workbench, fov 32

Transitions use `CameraControls.setLookAt(..., true)` with fov tweening, and DOF focus follows the target. User orbit is allowed within limits. Inputs are disabled during scripted sequences (fabricator), with a skip button.

### 26.15 Atmosphere and post-processing (`Atmosphere.tsx`, `Effects.tsx`)

- Dust: an InstancedMesh of tiny camera-facing quads (ultra 1 200 / high 800 / medium 400 / mobile 120 / low 0), slowly drifting with curl noise and only visible inside the light cones (opacity ∝ cone mask in the shader).
- Volumetric cones: drei `SpotLight` volumetric from the ceiling ring onto the core (high and up). Below that, a fake additive cone mesh with soft edges.
- Post-processing (`@react-three/postprocessing` `EffectComposer`, `multisampling={0}`), in this order:
  1. `N8AO` (ultra: quality high, halfRes false; high: medium; medium: halfRes true; mobile: off or halfRes low; low: off)
  2. `SSR` (ultra only, if stable; otherwise skip and rely on the reflector floor)
  3. `DepthOfField` (focus shots only; off on mobile and low)
  4. `Bloom` (mipmapBlur, luminanceThreshold 1.0, intensity 0.9 desktop / 0.6 mobile, radius 0.7)
  5. `ToneMapping` (AgX if available in the installed postprocessing version, otherwise ACES Filmic), with exposure 1.0 and user-adjustable ±1 EV
  6. `ChromaticAberration` (offset 0.0006, radial falloff; ultra/high only)
  7. `Vignette` (offset 0.25, darkness 0.6)
  8. `Noise` (opacity 0.035, premultiplied; it gives a film-grain realism; reduced to 0.02 on mobile)
  9. `SMAA` (all tiers except low; FXAA on low)
- A **Theme intensity** setting scales bloom, grain, CA and fog together (0.5–1.5).

### 26.16 Time scrubber

The desktop overlay has a timeline bar at the bottom (collapsed by default) that shows the event density for the last 24 h. Dragging it puts the Vault into **replay mode**: state = `reduce(events up to t)` (snapshot + events), the scene shows the past (pods, tanks, board), and a sepia-free but desaturated grade plus a "REPLAY 13:42:10" label marks the mode. "Live" returns to the present. Replay is read-only.

### 26.17 Schematic view (2D fallback, both platforms)

A top-down 2D rendition: the dais as a ring of 12 bays with pod glyphs in the status colours, tethers as curves, tanks as small vertical bars, the board as a table, and the meters as arc gauges. Same interactions and panels. It is used for reduced motion (optional), low-end devices, and when the user selects it. It is built with SVG (web) and Skia (mobile) from the same layout data (`packages/scene/src/layout.ts`).

### 26.18 Remaining screens (desktop routes; mobile equivalents in section 25)

- **Missions:** a list (filter by state), a "New mission" wizard (workspace, goal, planner, concurrency, budget, auto-approve plan), and a mission detail page with the plan editor (drag to reorder; edit the instructions, agent and acceptance for each task; add or remove tasks; validation; approve), the live task board, reviews, merge, tests, the report, and actions.
- **Councils:** a list and detail view with side-by-side member answers, the judge verdict and scores.
- **Schedules:** a list, editor (cron with a human-readable preview like "Every weekday at 09:00 IST"), history and missed fires.
- **Approvals:** a queue with filters (risk, agent), batch deny, and history.
- **Diffs:** a file tree plus the Monaco diff editor (side-by-side or inline), per task or per mission, with "Open in editor" (VS Code via the `code` CLI if found, or Antigravity via the station).
- **Workspaces:** add a folder (it must be a git repo), set the test and install commands, the default planner and concurrency, and clean worktrees.
- **Devices:** paired devices with platform, last seen, capabilities (editable), revoke, "Pair a phone" (QR + SAS), and vault key epoch and rotation.
- **Health:** providers (installed, version, capabilities, auth state, last probe, re-probe, smoke test), core (uptime, CPU, RSS, DB size, blob store size, event count), relay (connected, last frame, latency p50/p95 from acks), logs viewer (filter by level and module), and "Export diagnostics" (a zip with redacted logs, capabilities and settings, without secrets).
- **Settings:** section 37.


---

## 27. Asset pipeline (`assets/`, `assets/src/blender/`)

### 27.1 Sources (CC0 only; record each one in `assets/LICENSES.md`)

- HDRI: one dark studio or industrial interior HDRI from Poly Haven, in 1K (mobile), 2K (high) and 4K (ultra) versions, converted to `.hdr` or prefiltered with `@react-three/drei`'s loaders. Keep a procedural `Lightformer`-only environment as the offline fallback.
- PBR texture sets from ambientCG or Poly Haven: board-formed concrete, black terrazzo (or a polished dark stone used as a base for the procedural flecks), brushed metal normal and roughness, fingerprint smudge roughness, and fine scratches. Each set gets albedo, normal (OpenGL), roughness, AO and optional height, in 1K (mobile) and 2K (desktop).
- Fonts: Geist and Geist Mono (OFL) as WOFF2 for the 2D overlay and TTF for troika.

### 27.2 Procedural geometry (the default; no external models needed)

All hero objects are generated in code so the agent can build them without a modelling tool:
- Chamber: `CylinderGeometry` (open-ended, inward-facing) with UV scaling for the concrete texture, ribs as `BoxGeometry` instances, the ceiling as a disc with a recessed ring.
- Pods: `ExtrudeGeometry` of a hexagon `Shape` with bevel settings, plus a window cut via an inset shape (`holes`), with collar and lugs from `CylinderGeometry` / `BoxGeometry`.
- Bays: `LatheGeometry` profile (cradle) plus 3 arms (`RoundedBox` from drei).
- Tanks: `CylinderGeometry` plus `LatheGeometry` end caps.
- Racks, table, workbench, arm, consoles: `RoundedBox` compositions.
- Gauges: `CircleGeometry` face plus `ShapeGeometry` needle, with a canvas texture face.
- Split-flap: plane instances.
Merge static geometry with `BufferGeometryUtils.mergeGeometries` per material to cut draw calls. Target fewer than 250 draw calls on desktop and fewer than 120 on mobile at overview.

### 27.3 Baked lighting (Blender, headless, optional but preferred)

- `assets/src/blender/build_vault.py` rebuilds the static vault geometry in Blender with the same dimensions (it reads `packages/scene/src/layout.json`, which is exported by `pnpm scene:layout`), assigns simple materials, adds the ceiling ring as an emissive mesh and an area light, bakes **combined indirect + AO** into a lightmap per static mesh group (2048² desktop, 1024² mobile) with Cycles at 256 samples and denoising, and exports a GLB with `uv2` and lightmaps embedded.
- Run it with `blender -b -P assets/src/blender/build_vault.py -- --out assets/models/vault.glb --size 2048`.
- If Blender is not installed, the scene uses the procedural geometry plus N8AO, and `docs/DECISIONS.md` records that the bake was skipped. `pnpm assets:bake` prints clear instructions.

### 27.4 Optimization

- `gltf-transform` pipeline (`pnpm assets:optimize`): dedup, prune, weld, meshopt compression, texture compression to **KTX2** (UASTC for normal maps, ETC1S for albedo/roughness/AO), and resizing per tier. Output goes to `assets/dist/{desktop,mobile}/`.
- The loaders use `useGLTF` with Meshopt and `KTX2Loader` (with transcoder files copied to the public dir).
- Asset budgets: desktop total ≤ 45 MB (with 4K HDRI ≤ 60 MB), mobile ≤ 15 MB. A CI check fails the build if a budget is exceeded.

---

## 28. Quality tiers and performance budgets

### 28.1 Tiers (`packages/scene/src/quality.ts`)

| Setting | ultra | high | medium | mobile | low |
|---|---|---|---|---|---|
| DPR range | [1, 2] | [1, 1.75] | [1, 1.5] | [1, 2] (capped by device) | [0.75, 1] |
| Transmission samples | 10 | 6 | 4 | 3 | physical fallback |
| Core raymarch steps | 48 | 32 | 20 | 12 | 8 |
| Reflector floor res | 1024 | 768 | 512 | 256 | env reflections only |
| N8AO | full | medium | half-res | off (on for iPhone 15 Pro+ / flagship Android if fps allows) | off |
| SSR | optional | off | off | off | off |
| DOF | on | on | off | off | off |
| Bloom | full | full | full | light | light |
| Volumetric spots | real | real | fake cones | fake cones | none |
| Dust particles | 1 200 | 800 | 400 | 120 | 0 |
| Accretion particles | 4 000 | 2 500 | 1 500 | 600 | 300 |
| Dynamic point lights | 8 | 6 | 4 | 3 | 2 |
| Textures | 2K (4K HDRI) | 2K | 1K | 1K | 1K |
| Contact shadows | 512 | 512 | 256 | 128 | off |
| Shadow map (core spot) | on | off | off | off | off |

Initial tier detection uses the GPU tier (`detect-gpu`) plus the platform. The user can lock a tier in Settings. `PerformanceMonitor` adjusts between tiers at runtime with hysteresis (never more than one change per 5 s).

### 28.2 Budgets (must be measured and recorded in `docs/PERF.md`)

| Metric | Target |
|---|---|
| Desktop fps at 1440p, overview, 12 live pods, ultra/high | ≥ 60 on an RTX 3060-class or Apple M1-class GPU |
| Desktop frame time p95 | ≤ 20 ms |
| Mobile fps, mobile tier, 6 live pods | ≥ 30 on iPhone 13 / Pixel 7 class; ≥ 24 floor before fallback |
| Cold start to interactive (desktop) | ≤ 3.5 s (core ready ≤ 1.5 s; scene first frame ≤ 2.5 s) |
| Event → pixels latency (local) | ≤ 100 ms p95 |
| Event → pixels latency (relay, mobile on Wi-Fi) | ≤ 800 ms p95 |
| Core idle CPU | ≤ 2 % with no runs |
| Core memory | ≤ 250 MB RSS with 12 live runs (excluding child CLIs) |
| Renderer memory | ≤ 900 MB desktop, ≤ 400 MB mobile web content |
| Ledger query (30 days) | ≤ 150 ms |

### 28.3 Rendering rules

- No React state updates inside `useFrame`. High-frequency values come from `transient` zustand subscriptions into refs.
- Reuse geometries and materials. Dispose them on unmount. Use object pools for pulses and particles.
- `frameloop="always"` while something is animating, `"demand"` when idle for 10 s with the idle cinematic off (saves battery). The overlay keeps updating.
- Pause rendering entirely when the window is hidden or minimized (desktop), and when the app is backgrounded or the Vault tab is not focused (mobile).
- Pre-compile shaders at load (`gl.compile(scene, camera)` behind the loader) to avoid hitches on the first pod dock.

---

## 29. Local database (`packages/core/src/store/schema.ts`, drizzle)

Write the full drizzle schema and migrations. The tables and their key columns:

- `meta` (key, value): schema version, coreId, created at
- `settings` (key, value JSON, updated_at)
- `workspaces` (id, name, path, default_branch, test_command, install_command, default_planner_agent_id, concurrency JSON, created_at)
- `agents` (id, current_version, slug unique, deleted_at)
- `agent_versions` (agent_id, version, definition JSON, created_at; PK agent_id + version)
- `missions` (id, workspace_id, goal, planner_agent_id, state, plan JSON, plan_approved_at, budget JSON, branch, report_blob, created_at, finished_at)
- `tasks` (id, mission_id, task_key, title, agent_id, agent_version, state, depends_on JSON, worktree_path, branch, review JSON, attempts, run_id, created_at, finished_at)
- `runs` (id, parent_run_id, mission_id, task_id, council_id, agent_id, agent_version, provider, model_requested, model_reported, session_id, state, state_reason, cwd, argv_redacted JSON, pid, started_at, ended_at, exit_code, error_code, error_detail, native_subagent_tool_use_id, depth)
- `turns` (id, run_id, idx, role, started_at, ended_at, ttft_ms, usage JSON, blob_refs JSON)
- `tool_calls` (id, run_id, tool_use_id, name, input_blob, result_blob, is_error, started_at, ended_at, approval_id)
- `approvals` (id, run_id, tool, input_blob, preview, risk, reason, state, decision, decided_by_device, edited_input_blob, remember, created_at, decided_at, expires_at)
- `policy_memory` (id, scope ['run','agent'], scope_id, tool, input_hash, decision, created_at, revoked_at)
- `usage_buckets` (minute, run_id, provider, model, agent_id, workspace_id, mission_id, input, output, cache_read, cache_write, thinking, cost_reported, cost_estimated; PK minute + run_id + model)
- `quota_events` (id, provider, kind ['rate_limit','window_reset'], reset_at, raw, created_at)
- `memory` (mission_id, key, value, note, run_id, updated_at; PK mission_id + key)
- `events` (seq PK, ts, type, mission_id, run_id, parent_run_id, payload JSON, blob_refs JSON). This is the local append-only log; keep 30 days, then compact (keep snapshots + mission/run summaries).
- `snapshots` (seq PK, ts, state_blob)
- `blobs` (sha256 PK, size, gzip, created_at, last_access_at, pinned). Data is stored in files `blobs/ab/cdef…`. GC removes unpinned blobs not referenced for 30 days.
- `devices` (mirror: id, name, platform, capabilities, sign_pk, box_pk, revoked_at, last_seen_at)
- `command_log` (id PK, device_id, type, received_at, result, error) for idempotency and audit.
- `model_registry` (provider, model_id, display_name, context_window, source, verified_at, notes)
- `pricing` (provider, model_id, input_per_mtok, output_per_mtok, cache_read_per_mtok, cache_write_per_mtok, currency, source_note, updated_at)
- `schedules` (id, name, cron, tz, target JSON, enabled, skip_if_running, max_runtime_sec, last_fired_at, next_fire_at)
- `councils` (id, workspace_id, prompt, member_agent_ids JSON, judge_agent_id, state, verdict JSON, created_at, finished_at)

SQLite pragmas: `journal_mode=WAL`, `synchronous=NORMAL`, `foreign_keys=ON`, `busy_timeout=5000`. Database file: `<appData>/Null/null.db`. Back it up nightly to `null.db.bak` (keep 7 copies).

---

## 30. Error taxonomy (`packages/protocol/src/errors.ts`)

| Code | When | User-facing message (2D) | Recovery offered |
|---|---|---|---|
| `CLI_NOT_FOUND` | Binary missing | "Claude Code isn't installed or isn't on PATH." | Install link + Re-probe |
| `CLI_AUTH_REQUIRED` | Auth error in output | "Log in to Claude Code in a terminal: run `claude`, then return." | Re-probe |
| `PROVIDER_NOT_HEADLESS` | e.g. Antigravity | "Antigravity has no headless agent mode on this version. Use it as an IDE station." | Open station |
| `RATE_LIMITED` | Limit detected | "Claude usage limit reached. Resets ≈ 16:40 IST." | Wait / fallback agent |
| `CONTEXT_OVERFLOW` | Context exceeded | "Context window full." | Retry with summary |
| `MAX_TURNS` | Turn cap | "Stopped after 60 turns (limit)." | Continue (+30 turns) |
| `BUDGET_EXCEEDED` | Token or cost budget | "Budget reached: 500k tokens." | Raise budget and continue |
| `TIMEOUT` | Wall-clock timeout | "Timed out after 1h." | Retry |
| `POLICY_DENIED` | Policy deny | "Blocked by policy: git push is not allowed." | Edit policy |
| `APPROVAL_TIMEOUT` | No human answer | "No one approved within 10 min; denied." | Retry |
| `CRASHED` | Non-zero exit without result | "Process exited (code 1). Last stderr: …" | Retry / Logs |
| `PARSE_ERROR` | Output not parseable (persistent) | "Couldn't read Claude Code's output; CLI format may have changed." | Re-probe / Report |
| `WORKTREE_ERROR` | git failure | git's message | Open repo / Clean |
| `MERGE_CONFLICT` | Merge failed | "Conflicts in 3 files." | Resolve with agent / Manual |
| `CORE_CRASHED` | Core died | "Null core restarted; 2 runs were interrupted." | Retry runs |
| `RELAY_UNAVAILABLE` | Supabase down or offline | "Sync offline; local still works." | Auto-retry |
| `PAIRING_FAILED` | Bad proof, expiry or SAS mismatch | "Pairing failed: code mismatch." | Try again |
| `UNAUTHORIZED_DEVICE` | Bad signature, revoked device or capability | "This device isn't allowed to do that." | Devices screen |

Every error event carries `{ code, message, detail, retriable, suggestedActions[] }`. Raw details go to blobs.

---

## 31. Security requirements (write `docs/SECURITY.md` and `docs/THREAT_MODEL.md`)

31.1 **Threat model (STRIDE summary).** The assets are the source code in workspaces, the CLI sessions (indirectly), API keys, the vault key, and the ability to execute commands. The adversaries are a compromised relay, a stolen phone, a malicious repository (prompt injection), a malicious MCP server, a local malware process, and network attackers.

31.2 **Prompt injection.** Repository content, tool output, web pages and shared memory are untrusted.
- Agents cannot change their own policy, budgets or roster. All enforcement is in the core.
- `null.delegate` validates the target against the roster and limits. Delegation text is treated as data.
- Approval previews show the **exact** command and paths that will execute, not the agent's description of them.
- The high-risk patterns (section 19.1) always require approval, even with remembered rules, unless the user explicitly creates an agent-level allow regex for that exact pattern.
- Mission plans are shown for human approval by default (`autoApprovePlan` off).
- Reports and summaries are rendered as sanitized markdown (no raw HTML, no remote images; links show their URL and open in the system browser only after confirmation).

31.3 **Electron hardening:** section 24.6.

31.4 **Mobile:** keys live in SecureStore with `requireAuthentication` for the vault key on supported devices; there is a biometric app lock (default on); screenshots are blocked on approval and Inspector screens (Android `FLAG_SECURE`; iOS shows a blur on app-switcher snapshots); jailbreak/root detection shows a warning only.

31.5 **Relay:** E2E encryption plus signatures (section 21), RLS on every table and topic, no service key in clients, pairing with a SAS, revocation and rotation.

31.6 **Supply chain:** a committed lockfile, `pnpm audit` in CI (fails on high/critical in production dependencies), pinned GitHub Actions by SHA, no postinstall scripts from unknown packages (`pnpm.onlyBuiltDependencies` allow-list: better-sqlite3, electron, esbuild and similar).

31.7 **Child processes:** spawn with `shell: false` (except the gated `null.shell` after policy), an argv array (no string concatenation), and a minimal environment: `PATH`, `HOME`/`USERPROFILE`, `LANG`, `TERM=dumb`, `NO_COLOR=1`, the provider's needed variables (detected by the probe; never secrets of other providers), `NULL_RUN_TOKEN` and `NULL_CORE_SOCKET` (for null-mcp/null-hook only), plus user-approved per-agent variables. Never pass Supabase tokens, the vault key or other providers' API keys.

31.8 **Filesystem:** realpath checks on every path from agents or clients, worktrees under `.null/`, blob paths derived from hashes only, no deletion outside `.null/` and `null/*` branches.

31.9 **Logging and redaction:** pino redact paths plus regex redaction for common secret formats (`sk-…`, `sk-ant-…`, `AIza…`, `ghp_…`, `xox…`, JWTs, PEM blocks) applied to logs, events (in `stderr` and `raw`), blobs shown in the UI (masked with a reveal button for local desktop only) and diagnostics exports.

31.10 **Local IPC:** the socket file has mode 0600 inside a 0700 directory. Windows named pipes carry an ACL limited to the current user SID. Per-run tokens are compared in constant time.

31.11 **Rate limiting:** per device, at most 20 commands/s and 2 approval resolutions/s. Pairing attempts are limited to 5 per 10 minutes.

31.12 **Data export and deletion:** "Delete all cloud data" (an RPC that deletes the user's rows and calls `auth.admin` deletion via a Supabase Edge Function with the service role kept **only** inside that function) and "Wipe local data" (DB, blobs, keys).

---

## 32. Compliance and terms posture

- Null automates only the user's own, locally installed official CLIs with the user's own logins, on the user's own machine.
- Null does not resell, share, proxy or multiplex subscription access to other people. The README states that the app is for **personal use** and that sharing a core across multiple people is not supported.
- Null does not circumvent rate limits; it respects them and shows them.
- Null labels API-billed usage separately from subscription usage.
- A `docs/TERMS_NOTES.md` file summarizes, in plain language, what to check in each vendor's current terms before using Null on servers or with teams, with links the user should verify themselves.

---

## 33. Observability

- Core logs: pino JSON to `<appData>/Null/logs/core-YYYY-MM-DD.log` (rotated daily, kept 14 days), with modules as child loggers (`adapter.claude`, `relay`, `policy` and so on).
- Renderer and main logs go to the same folder (separate files) through electron-log.
- The Health screen's logs viewer tails these files.
- Metrics (internal only, shown on Health): events per second, frame publish latency, relay ack latency, the queue length, child process count, SQLite write latency, blob store size.
- No third-party telemetry or crash reporting by default. An optional, off-by-default "Send crash reports" setting uses Sentry with heavy redaction and is documented. If you implement it, its DSN comes from configuration and is never hardcoded.

---

## 34. Testing strategy

### 34.1 Unit (vitest)

- `protocol`: every schema has positive and negative tests; the status pattern functions are deterministic.
- `state`: the reducer, tested by replaying fixture event logs and comparing against snapshot states (golden files); selector tests; an idempotency test (applying the same event twice is a no-op, by seq).
- `core/providers/*/parser`: golden tests against recorded fixtures (sim fixtures, plus real CLI transcripts captured by the smoke test in development and scrubbed). Also tests for malformed lines, huge lines, unknown event types and partial lines.
- `core/providers/*/args`: an argv snapshot per capability combination; no secrets in argv.
- `policy`: a table-driven test of 80+ cases (allow/ask/deny/risk), including path traversal, symlink escape, regex edge cases and remembered rules.
- `orchestration`: DAG validation (cycles, missing deps, bad inherits), scheduler fairness and concurrency under the sim provider, review loops, budget inheritance and loop protection.
- `crypto`: cross-platform vectors, frame encrypt/decrypt/verify, tamper detection (bit flips in ct, nonce, ad and sig), wrong epoch, replayed commands, expired timestamps.
- `relay`: framing, chunking, gap detection and refill (against a mocked Supabase client).
- `usage`: bucket aggregation, cost basis selection, context computation and window estimates.

### 34.2 Integration

- The core with the sim adapter end to end: start mission → plan → tasks → review → merge (in a temporary git repo created by the test) → tests → report. Assert on the event sequence and the database state.
- Null MCP server: spawn `null-mcp` the way a CLI would (stdio), call every tool, and verify policy enforcement and IPC authentication (a wrong token is rejected).
- Supabase: run `supabase start` locally in CI, apply the migrations, and run the RLS test suite (two users; cross-access denied). Test pairing end to end with two simulated clients.
- Optional real-CLI tests (`pnpm test:real`), skipped unless `NULL_REAL_CLI=1`: a single smoke run per installed provider.

### 34.3 End to end

- Desktop: Playwright with `_electron.launch` on the sim provider. Scenarios: first-run onboarding, create an agent in the Forge (assert that the pod appears in the Armory), start a run (assert the pod docks and the tokens rise), approve an approval with the keyboard, start a mission and approve the plan, open the Inspector and verify the prompt-assembly parts, Ledger totals, and the replay scrubber. Visual regression screenshots of the Vault at fixed sim timestamps (with a deterministic seed and time) with a tolerance threshold.
- Mobile: Maestro flows on an Android emulator with the sim provider via a local core: pair (with a test hook that injects the QR payload), see live runs, approve, start a run, open the Inspector.

### 34.4 Performance tests

`pnpm perf:scene` launches the desktop app with the sim `subagent-storm` scenario at ×5 speed, collects fps and frame times for 60 s per tier via an in-app perf recorder, and writes `docs/PERF.md`. CI fails if a regression exceeds 15 % against the stored baseline (runs on a self-hosted GPU runner if available; otherwise it is a manual step documented in the README).

---

## 35. CI/CD

- `.github/workflows/ci.yml`: install (pnpm, cache) → lint → typecheck → unit → integration (with Supabase local via the CLI in Docker) → desktop E2E under xvfb (Linux) → build the desktop app (all 3 OSes in a matrix, unsigned on PRs) → asset budget check → `pnpm audit`.
- `.github/workflows/release.yml`: on a tag `v*`, build and sign (if the secrets exist) desktop artifacts, publish a GitHub Release (used by auto-update), and trigger an EAS build and submit for mobile (if EAS credentials exist).
- Versioning: Changesets with one version for all apps. The protocol version is checked at connection time: mismatched major versions show "Update Null on your phone/desktop".

---

## 36. Accessibility

- All overlay controls are keyboard-reachable with visible focus. Aria roles and labels are set, and live regions announce state changes ("Builder is awaiting approval").
- A screen-reader summary of the Vault: a hidden structured list that mirrors the scene (bays, pods, states, tokens) and updates live, but politely (at most every 5 s).
- Contrast: text in the overlay ≥ 4.5:1 against the panel background over the darkest and brightest scene areas (test with captured scene backgrounds).
- Reduced motion (section 3.7). Optional high-contrast mode: thicker borders, no backdrop blur, solid panels.
- Mobile: Dynamic Type support up to XL in native screens, VoiceOver and TalkBack labels, and hit targets ≥ 44 pt.

---

## 37. Settings catalogue (all persisted in `settings`; mobile can change the ones marked M)

| Group | Settings |
|---|---|
| General | Launch at login, keep running in tray, timezone (default Asia/Kolkata), language (en), units |
| Account and sync | Signed-in user, sync on/off, private notifications (M), command queue TTL, frame retention |
| Providers | Per provider: enabled, binary path override, default model, concurrency, quota windows and observed limits, re-probe, smoke test |
| Models | Model registry editor (context windows), pricing table |
| Policy | Default permission mode, approval timeout, approve-delegations toggle, global command deny list, remembered rules (revoke), high-risk patterns |
| Orchestration | maxLiveRuns, per-mission concurrency, auto-approve plan (off), review on/off, reviewer pairing, merge strategy, worktree retention |
| Appearance (M) | Quality tier (auto/locked), theme intensity, exposure, bloom, grain, reduced motion, schematic mode, idle cinematic, high contrast |
| Sound (M) | Master volume, per-category toggles, mobile haptics |
| Notifications (M) | Approvals, completions, failures, rate limits, quiet hours |
| Data | Ledger retention, event retention, blob GC, export, wipe local data, delete cloud data |
| Devices | Pairing, capabilities, revoke, rotate vault key |
| Advanced | Log level, developer tools (desktop), sim provider visibility, protocol inspector (shows raw frames) |

---

## 38. Configuration and environment

`.env.example`:
```
# Supabase (publishable/anon key only — never the service role key)
SUPABASE_URL=
SUPABASE_PUBLISHABLE_KEY=
# Optional
NULL_ENV=development
NULL_DATA_DIR=            # override app data dir (headless core)
NULL_REAL_CLI=0           # enable real-CLI integration tests
SENTRY_DSN=               # only if crash reporting is enabled by the user
```

Mobile reads `EXPO_PUBLIC_SUPABASE_URL` and `EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY` (public by design; RLS protects data).

The first run on desktop runs an **onboarding flow** (also a 3D moment: the vault doors open, the lights come up ring by ring):
1. Welcome and the honest-limits summary (section 4), in 5 short bullets.
2. Provider detection (probe results, with install/login guidance for missing ones).
3. Add the first workspace (a folder picker; it must be a git repo).
4. Optional: sign in and pair a phone.
5. Optional: a smoke test per provider.
6. Seed the agent templates; the camera flies to the Armory.

---

## 39. Root scripts (`package.json`)

```
dev:desktop      → turbo run dev --filter=@null/desktop...
dev:mobile       → pnpm --filter @null/mobile start --dev-client
dev:sim          → NULL_FORCE_SIM=1 pnpm dev:desktop   (all providers replaced by sim)
dev:core         → pnpm --filter @null/core dev:headless
build            → turbo run build
build:desktop    → pnpm --filter @null/desktop dist
typecheck        → turbo run typecheck
lint             → turbo run lint
test             → turbo run test
test:int         → turbo run test:int
test:e2e         → pnpm --filter @null/desktop test:e2e
test:real        → NULL_REAL_CLI=1 turbo run test:real
perf:scene       → pnpm --filter @null/desktop perf
assets:fetch     → node scripts/fetch-assets.mjs      (downloads CC0 assets listed in assets/manifest.json, with sha256 verification)
assets:optimize  → node scripts/optimize-assets.mjs
assets:bake      → node scripts/bake.mjs              (runs Blender headless if available)
scene:layout     → tsx packages/scene/scripts/export-layout.ts
db:generate      → pnpm --filter @null/core drizzle-kit generate
supabase:start   → supabase start
supabase:reset   → supabase db reset
```

---

## 40. Execution order (dependency order within the single phase; do not stop between items)

1. Initialize the monorepo: pnpm workspace, Turborepo, base tsconfig, ESLint, Prettier, editorconfig, gitignore, `.nvmrc`, root scripts, CI skeleton. Create `docs/PROGRESS.md` and `docs/DECISIONS.md`.
2. `packages/protocol`: status vocabulary, agent schema, plan schema, events (every type and payload), commands, errors, version constants, plus tests.
3. `packages/crypto`: node/web implementation, test vectors and tests. RN entry point (implemented against react-native-libsodium, tested in the mobile app's test harness).
4. `packages/state`: reducer for every event, selectors, transient channels, zustand store factory, golden tests.
5. `packages/sim`: the sim adapter and all scenarios, deterministic with a seed.
6. `packages/core` store: drizzle schema, migrations, repositories, blob store, plus tests.
7. Core bus: event sequencer, persistence, snapshots, command router with signature verification, idempotency and capabilities.
8. Providers: types, registry, **probe**, then the Claude Code adapter (args, parser, hooks, permission routing), the Gemini CLI adapter (settings injection, gated tools), the Antigravity adapter and station, the API adapters, plus the parser golden tests. Run the probe on this machine and record the real flags and fields in `docs/CAPABILITIES.md`; adapt the adapters to them.
9. `null-mcp` and `null-hook` binaries, plus the IPC server in the core, plus tests.
10. Policy engine and approvals, plus the table-driven tests.
11. Git worktree manager, plus tests against temporary repos.
12. Run manager and supervisor (budgets, timeouts, kill trees, native sub-agent virtual runs, delegation), plus tests with sim.
13. Usage accounting, model registry, pricing and quota windows, plus tests.
14. Orchestration: missions (planner, validation, scheduler, review, merge, tests, report), councils, schedules, fallback, plus integration tests with sim.
15. The local transport (MessagePort) and the headless core entry point.
16. Supabase: migrations, RLS, realtime authorization, pg_cron jobs, the delete-account edge function, plus RLS tests.
17. `packages/relay`: publisher (encrypt, sign, batch, chunk, persist), client (catch-up, gaps, commands, inbox), presence, plus tests.
18. Pairing flow (core side plus a shared client logic module), plus an integration test.
19. Push notifier (Expo Push API, generic bodies, receipts).
20. `packages/ui`: design tokens from section 6, the panel system, pills, tables, charts, the command palette, toasts, forms, the Monaco wrapper.
21. `packages/scene`: quality tiers, materials, shaders (singularity, filament, liquid, pulses), the procedural geometry library, layout data, then each component in this order: VaultEnvironment → VaultArchitecture → NullCore → DockRing/AgentPod → SubPod/TetherLayer → ContextTanks → Armory → SolariBoard → QuotaMeters → MissionTable → Fabricator → AntigravityStation → Atmosphere → CameraRig → Effects → SceneAudio → Schematic view → time scrubber hooks. Develop every component against `pnpm dev:sim`.
22. Assets: fetch CC0 assets, optimize to KTX2 and meshopt, the Blender bake script (run it if Blender exists), licences, budget check.
23. `apps/desktop`: main process (windows, the core host utility process, preload, IPC guards, safeStorage, auth via deep link, tray, shortcuts, notifications, CSP, fuses, updater), the renderer routes and every screen from section 26.18, onboarding, settings.
24. `apps/mobile`: Expo config, dev build setup, auth, pairing, relay transport, crypto, VaultDom with the perf guard and the Skia Schematic, every tab and stack screen, approvals with biometrics and haptics, push, offline cache, settings.
25. End-to-end wiring checks: desktop + mobile against a local Supabase with the sim provider (pair, live updates under 800 ms, approval from the phone, start a mission from the phone).
26. Real-provider verification: with Claude Code and Gemini CLI logged in on this machine, run the smoke tests, a real single run per provider, a real two-task mission (Claude builder + Gemini reviewer) on a sample repo created in `/tmp`, and a real cross-provider delegation (Claude → Gemini scout). Record the results in `docs/PROGRESS.md`, including any problems.
27. Performance pass: measure against section 28.2, optimize until the budgets are met (or document the exact gap and why), and write `docs/PERF.md`.
28. Security pass: walk `docs/THREAT_MODEL.md`, run `pnpm audit`, verify the Electron fuses and CSP, verify that the redaction catches the seeded fake secrets, verify the RLS tests, and verify that no secrets appear in events, logs, argv or pushes (with an automated test that greps all outputs of an E2E run for the seeded fake secret strings).
29. Accessibility pass (section 36).
30. Documentation: README (install, CLI login steps, pairing, honest limits, terms notes, troubleshooting), ARCHITECTURE, PROTOCOL, SECURITY, THREAT_MODEL, CAPABILITIES, PERF, DECISIONS, PROGRESS.
31. Final acceptance: tick every item in section 41 in `docs/PROGRESS.md`, with evidence (test name, screenshot path or command output).

---

## 41. Acceptance criteria (all must be true)

**Foundation**
- [ ] `pnpm i && pnpm typecheck && pnpm lint && pnpm test` passes on a clean clone.
- [ ] `pnpm dev:sim` launches the desktop app with every scenario selectable from the Health → Sim panel.
- [ ] `pnpm test:int` passes, including Supabase RLS tests and the mission end-to-end with sim.

**Providers**
- [ ] The probe correctly reports installed/version/capabilities for Claude Code and Gemini CLI on this machine, and the results are in `docs/CAPABILITIES.md`.
- [ ] A real Claude Code run streams text deltas (or per-message updates if deltas are unsupported), tool calls, usage, and a final result with reported cost, all visible in the Inspector, with raw lines available.
- [ ] A real Gemini CLI run shows usage stats and tool calls; gated shell/write requests appear as approvals.
- [ ] Antigravity is correctly detected (or reported as missing). If it is not headless, the station opens a worktree in the IDE, and file changes appear on the station pod.
- [ ] Claude native sub-agents appear as child pods with their own token accounting.
- [ ] Null delegation works Claude → Gemini and Gemini → Claude, with tethers, budgets inherited and results returned to the parent.

**Orchestration**
- [ ] A mission plans (JSON validated), shows the plan for approval, runs tasks in parallel worktrees, cross-reviews, merges into `null/mission/<id>`, runs tests, and produces a report.
- [ ] A council with 3 members and a judge produces a scored verdict.
- [ ] A schedule fires on time while the core runs, and missed fires are listed.
- [ ] Rate limits show countdowns. The fallback agent takes over when configured.
- [ ] Budgets stop runs and subtrees exactly at the limit (± one message).

**Agents**
- [ ] Creating, editing, versioning, restoring, duplicating and deleting agents works from desktop and mobile.
- [ ] "Create from description" pre-fills a valid definition.
- [ ] The Fabricator animation plays on save, and the pod appears in its Armory slot.

**Telemetry**
- [ ] Per-run tokens (in/out/cache read/cache write), context %, tps, TTFT, turns, tool calls and cost (with basis) are correct against the raw CLI output for at least 3 real runs (verified by a script that recomputes them from the raw lines).
- [ ] Ledger totals equal the sum of the runs. CSV export matches.
- [ ] Quota gauges show `≈` when estimated, and pin to 100 % on a rate limit.
- [ ] Unknown context windows show "window unknown"; nothing is guessed.

**Realtime and security**
- [ ] The phone pairs via QR and SAS. Events appear on the phone ≤ 800 ms p95 after the desktop shows them (measured).
- [ ] Approving from the phone unblocks the agent; high-risk approvals require biometrics.
- [ ] Supabase tables contain only ciphertext for payloads (verified by a test that scans the `event_frames` rows for any known plaintext marker).
- [ ] Revoking a device rotates the vault key; the revoked device can no longer decrypt new frames (tested).
- [ ] Commands with a bad signature, an expired timestamp, a replayed id or a missing capability are rejected (tested).
- [ ] No secrets appear in logs, events, argv, pushes or diagnostics exports (automated grep test).
- [ ] The Electron security checklist passes (contextIsolation, sandbox, CSP, fuses, navigation blocking).

**3D and UX**
- [ ] The Vault renders every element of section 26 with the materials of section 6.4; screenshots from all named camera shots are saved to `docs/screenshots/`.
- [ ] All state transitions from section 6.11 are visible on pods, with the matching LED patterns and sounds.
- [ ] Context tanks, tethers with pulses, the Solari board, the quota meters, the mission table and the Null Core react to live data.
- [ ] Performance budgets from section 28.2 are met or the gaps are documented with numbers.
- [ ] Mobile falls back to Schematic automatically below 24 fps, and the user can force either mode.
- [ ] The time scrubber replays the last 24 h accurately.
- [ ] Reduced motion, keyboard navigation, the screen-reader summary and high contrast all work.

**Docs**
- [ ] The README lets a new user go from a clean machine to a running mission and a paired phone.
- [ ] `docs/DECISIONS.md` records every open choice; `docs/PROGRESS.md` shows each execution-order item with evidence.

---

## 42. Definition of done

Null is done when a user can:

1. Install Null Desktop, log in to Claude Code and Gemini CLI in a terminal, and open Null, which detects both.
2. Watch the vault doors open, see the agent templates hanging in the Armory, and build a custom agent with two sub-agents in the Forge, then see it assembled and racked.
3. Pair a phone in under a minute.
4. From the phone, start a mission on a real repository. On the desktop, watch the plan appear on the mission table, approve it from the phone, and watch pods glide down the rail, dock and glow; tethers spark as agents delegate across Claude and Gemini; context tanks fill; the split-flap board clatters; and the quota needles swing.
5. Approve a risky command from the phone with Face ID, and see the agent continue within a second.
6. Open any agent's Inspector and read every prompt part Null sent, every message, tool call and result, and every token count, exactly as the CLI reported it.
7. End the day in the Ledger, knowing what was used, by which model and agent, and what it would have cost on the API.

Everything is real or labelled, nothing leaks, and it looks like a machine you could touch.

**Build it now. One phase. Start with section 40, item 1.**
