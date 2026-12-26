# Build an agentic infrastructure platform

> The owner widened this brief on 2026-12-26: any provider, any AI, one world of nested infrastructures. Where they differ, [D-29 to D-33](DECISIONS.md) win.

You are the lead engineer of a new open-source project. Build it with me in milestones, as described below. The project is named **Infrarium** (executable and CLI command: `infrarium`).

## 1. The product

A desktop-first platform (Windows, macOS, Linux) where **AI agents create and run IT infrastructure** and people watch it live in an explorable 3D/2D world, like a factory with machines and processes. Human management is optional: people give goals and rules, and can inspect or step in at any time.

The platform **coordinates existing tools** (OpenTofu/Terraform, AWS CLI, SSH, later Ansible, kubectl, CI/CD, monitoring). It does not replace them.

Pitch: "Keep your tools. AI agents run them together, and you see everything in one world."

**Primary user:** DevOps engineers. Secondary: solo developers, team leads, security leads.

## 2. Non-negotiable principles

1. **Agent first.** Every capability is available to agents, not only through the UI.
2. **No side effects.** Adding the platform is read-only at first. Removing it leaves all infrastructure running and usable with standard tools.
3. **Not a single point of failure.** No deployed service depends on the platform. No required agent on servers, no traffic through it.
4. **Infrastructure as code** is the source of truth, in the user's own Git repository and state backend. No proprietary format that other tools need.
5. **No credential storage.** Use the user's existing sessions (AWS CLI profiles, SSH config). Store profile names and host aliases only.
6. **Simulate before creating**, with the estimated cost.
7. **Idempotent** operations, **immutable** revisions, replacement of stateless servers over manual patching. Treat databases and disks with extra care.
8. **Safe concurrency:** one writer per environment, state locks, queued changes, outdated plans rejected.
9. **Recoverable:** a journal of every action; after a crash or computer reset, inspect reality and make a new plan. Never blindly replay.
10. **Secure:** least privilege, no secrets in code, logs or prompts, encrypted state, tamper-evident audit log.
11. **Honest display:** simulated, estimated, delayed and live data always look different.

## 3. Autonomy levels

Set per environment. Only a human can change the level. Enforced in the engine, not by instructions to the agent.

| Action | Strict | Automatic (default) | Full access |
|---|---|---|---|
| Observe, diagnose, simulate | Alone | Alone | Alone |
| Restart or replace a failed server | Asks | Alone | Alone |
| Scale within budget | Asks | Alone | Alone |
| Add a paid resource | Asks | Alone if within budget | Alone |
| Change network or security rules | Asks | Alone if closing access, asks if opening | Alone |
| Delete data or destroy an environment | Asks | Asks | Alone, after backup |
| Exceed budget | Blocked | Asks | Alone, up to a hard ceiling |

Also: a stop button that pauses all agents, temporary boosts that expire, user-written rules (for example "never open the database to the internet"). While waiting for approval, agents continue unrelated safe work.

An agent with a terminal can bypass the platform. Offer a **protected mode** (only the engine holds the privileged profile, under a separate account or on the runner; agents get read-only access at most) and a **simple mode** that clearly says the rules are advisory.

## 4. Architecture

```
Claude Code / Claude Desktop / Codex / others ── MCP ─┐
Terminal ─────────────────────────────────────── CLI ─┼─> Local engine ─> adapters ─> tools ─> infrastructure
Desktop app ──────────────────────────────── UI/API ──┘   (model, rules, approvals, journal, events)
```

- **Engine:** the only place where changes happen. Can run locally or as an always-on **runner** on a server.
- **Adapters:** each implements any of detect, read, plan, act, observe. Adding a tool must not change the core.
- **Model:** generic things, links and events, so pipelines and costs fit later.
- **Agent roles:** Architect, Builder, Watcher, Fixer, Auditor (can block the others). Loop: observe, diagnose, plan, simulate, check rules, apply, verify, record. On failed verification, restore the previous revision where safe.
- **Interface tools for agents:** `focus`, `highlight`, `create_view`, `replay`, `add_panel`. Views are versioned text files. Changing the view never grants more rights. The camera does not jump while the user explores unless they asked.
- **Custom experiences:** agents compose new views from platform building blocks (scene, data, timeline, simulation, panels). Generated code runs in a sandbox and acts on infrastructure only through the engine's rules.

**Stack (decided).** Raise it with me before changing it, and check current documentation, licenses and versions before adding dependencies.

| Layer | Choice |
|---|---|
| Engine, CLI and runner | Go, shipped as one executable |
| MCP server | Official MCP Go SDK |
| Desktop shell | Electron (chosen over Tauri for consistent 3D rendering on Linux) |
| Interface | TypeScript, React, Vite |
| 3D and 2D | Three.js with React Three Fiber |
| UI to engine | HTTP plus WebSocket, same for a local engine or a remote runner |
| Contract | OpenAPI, generating Go and TypeScript types |
| Local data | SQLite; PostgreSQL later, only for shared team runners |
| Infrastructure | OpenTofu, AWS CLI, SSH, run as external tools |
| Cost and rehearsal | Infracost and AWS Emulator, both behind replaceable adapters |
| Tests and releases | Go tests, Vitest, Playwright, GitHub Actions on Windows, macOS and Linux |

One repository with `engine/`, `desktop/` and `api/`. No Kubernetes, microservices or message queue. Follow Electron security practice: context isolation and sandbox on, no Node access in the interface, and an authenticated local API.

In Milestone 0, plan an early performance test: a 3D scene with a few thousand blocks on modest Linux, Windows and macOS machines.

## 5. The visual world

- Real-time 3D with rotate, zoom and fly-to, plus a 2D view.
- VPC and subnets as zones; resources as blocks; animated traffic through gateways, load balancer and servers; security groups visible on demand.
- Click any component: role, links, rules, health, cost, history.
- Planned resources appear as transparent "ghost" blocks and turn solid as they are created.
- Agents are visible as characters or drones; show what each is doing and why.
- Timeline slider to replay and compare revisions.
- Provider themes with their colors and service icons; a generic theme for VPS and custom resources. Official icons belong to the providers: do not commit them to the repository or alter them, and check their terms.

## 6. Simulation and history

- **Preview:** plan of what is created, changed, destroyed.
- **Cost:** monthly estimate, assumptions, largest items, savings suggestions, traffic slider.
- **Rehearsal:** local emulator. State clearly that it does not prove IAM, security or a real deployment.
- **What-if:** more traffic, a failed server.
- **Checks:** catch designs that would fail on the real cloud (for example, a load balancer or database subnet group without two availability zones).
- **Revision:** Git commit, plan, requester, agent, approval, result, cost, state snapshot reference.
- **Rollback** warns that deleted data does not return. **Destroy** shows what will disappear and backs up databases first; in Strict and Automatic a human confirms by typing the environment name.

## 7. Version 1 scope

Terraform/OpenTofu on AWS, plus SSH detection for a VPS. Both **import an existing project** and **start from a goal** (propose at least two designs with costs, for example for a Node.js app with PostgreSQL).

Later, do not build yet: Azure, GCP, Oracle, full VPS and on-premise management, Pulumi, CloudFormation, Ansible, Kubernetes, CI/CD, FinOps with real billing, security posture, plugin marketplace. Keep the design open for them.

## 8. Milestones

Stop after each one, show me a working result and wait for my go-ahead.

| # | Milestone | Accepted when |
|---|---|---|
| 0 | Design: architecture, data model, threat model, stack choice, story priorities (must / should / later) | I approve the documents |
| 1 | Import and view a project in 2D/3D | The scene matches the code; `tofu plan` is unchanged |
| 2 | Simulate and cost | Ghost blocks, estimate and a detected design error are shown |
| 3 | Apply, live animation, revisions, destroy, rollback | A repeated request changes nothing; killing the engine mid-apply recovers cleanly |
| 4 | MCP server and CLI, autonomy levels, rules | Claude Code can request a change; a forbidden one is blocked and logged |
| 5 | Runner, health, agent repair, concurrency | A failed server is replaced within the rules; conflicting changes are queued or rejected |
| 6 | Custom experiences, restore, uninstall, packaging | Restore works on a clean machine; after uninstall the app stays up and `tofu plan` is unchanged |

## 9. User stories

Format: As a DevOps engineer, I want to...

**Start and connect:** describe an app and budget and get designs; import my project; use my existing AWS CLI and SSH; connect any agent by MCP, CLI or API; use it on Windows, macOS and Linux.
**Build:** simulate with cost first; watch resources appear live.
**Explore:** inspect any component; follow traffic; recognize providers at a glance; replay what happened.
**Run:** have agents manage continuously, also while my computer is off; repair failures without waking me.
**Control:** choose autonomy per environment; stop or boost agents; be asked without everything stalling; enforce rules; roll back; destroy safely.
**Customize:** ask why my app is slow and be shown; ask for a manager view; have an agent compose a custom experience I can keep or discard.
**Trust:** add and remove with no side effects; restore after a computer reset; safe retries and concurrency; clean crash recovery; least privilege; no dependency of my services on the platform.

## 10. How to work

- Start with Milestone 0. Ask me only the questions whose answers change the design.
- **Never create, change or destroy real cloud or server resources without my explicit approval for that action.** Develop with fixtures, mocks and a local emulator.
- Small commits, tests with every feature, and CI on the three operating systems.
- Test the principles directly: idempotence, crash recovery, concurrency, uninstall, rules that cannot be bypassed in protected mode.
- Say plainly what is unfinished, simulated or untested. Do not fake a feature.
- Keep README, architecture decisions and a progress file current, so a new session can continue.
- The project will be open source, but the license is not decided. Do not add one; prefer dependencies compatible with both permissive and copyleft options, and flag any that are not.

## 11. Working as Claude Code

- **First session:** work in plan mode for Milestone 0 and write no application code until I approve it. Save the documents in `docs/`.
- **Memory between sessions:** create a short `CLAUDE.md` with the non-negotiable principles, the safety rule, build and test commands, and a pointer to `docs/PROGRESS.md`. Update both at the end of each milestone. Save this prompt as `docs/BRIEF.md`.
- **Tasks:** keep a task list for the current milestone only.
- **Subagents:** use them for independent research, and have a fresh one review each milestone against its acceptance test and the principles.
- **Guardrails:** propose permission rules in `.claude/settings.json` that block or ask before cloud and destructive commands (`aws`, `tofu apply`, `tofu destroy`, `ssh`). Do not treat them as a complete barrier: run development with no real cloud credentials in the environment.
- **Verify, don't assume:** read the current official documentation before using a library, CLI or protocol, MCP included.
- **Done means run:** run the tests and the app before saying something works, and show me how to check it myself.
