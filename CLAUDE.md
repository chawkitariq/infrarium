# Infrarium

AI agents create and run infrastructure through existing tools; people watch in a 3D/2D world.
**Start with [docs/PROGRESS.md](docs/PROGRESS.md).** Full brief: [docs/BRIEF.md](docs/BRIEF.md). Design: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md), [docs/CODE-OR-DIRECT.md](docs/CODE-OR-DIRECT.md).

## Safety rule

**Never create, change or destroy a real cloud or server resource without the owner's explicit approval for that action.** Use fixtures, mocks and the local emulator. Work with no real cloud credentials in the environment.

## Rules of the owner, approved 2026-12-28

They win over the original brief and every older document.

**Vision**
1. See and manage all the IT of a company in one living 3D world.
2. AI agents do the work with the native tools (cloud command lines, SSH). The human decides, at the top.
3. One infrastructure in cascade: each place can hold others, without limit.
4. No cloud and no AI has a special place.

**Interface**

5. Simple, intuitive, readable, light. Adding something to a screen means removing or folding something else (budget: `desktop/src/ds/README.md`).
6. Every change is seen in 3D before it is validated, with its cost.
7. It is always clear who does what, and why.
8. Professional quality, one design system. New screens go through the prototype first.
9. Navigation and zoom work the same everywhere.
10. Simulated, estimated, delayed and live always look different.

**Agents**

11. The built-in agent is central. MCP is secondary and apart in the interface.
12. Creating and changing goes through the agent first. Adding by hand stays possible, and the agent makes the links.
13. All management goes through Infrarium, which keeps the history.
14. One family of AI at a time, model always visible, no token limit imposed.

**Infrastructure**

15. As code (the provider's own format or a third party's) or on the fly, which can be turned into code.
16. Removing Infrarium breaks nothing: services never depend on it.
17. No secret in code, logs or conversations. Keys stay in the system's store.

**Work**

18. No action on a real resource, and no GitHub Actions run, without the owner's yes.
19. Take the initiative. Ask only what changes the design. Stop for approval only before a new milestone of the app.
20. What no longer fits is removed, without backward compatibility (D-55).
21. Testing the app on Windows takes one double-click (D-56).
22. Say what is simulated, unfinished or untested.
23. Keep the technologies of the brief; propose any change first. No license for now.
24. Answer in the language of the owner's last message.

## How the engine keeps them

- Every capability is in the API, MCP and CLI, not only the UI. Human-only operations are the listed exception.
- Each resource has one manager. What it should be is in the code, or at the provider when managed directly; Infrarium keeps the history, never the only copy (D-47).
- Store only profile names, host aliases and a reference to the AI key.
- Idempotent operations, immutable revisions, extra care for databases and disks.
- One writer per environment; outdated plans are rejected. After a crash, inspect reality and make a new plan. Never replay.
- Least privilege; tamper-evident audit.
- The engine never calls an AI. Built-in agents run in a separate process with the same rights as external ones.
- Policy is enforced in the engine, never by instructions to an agent. When an effect is unknown, ask (exact rule: D-12).

## Working rules

- Read current official documentation before using a library, CLI or protocol. Check license and version before adding a dependency.
- Tests with every feature. Run tests and the app before saying something works.
- Do not commit provider icons.
- At the end of a milestone, have a fresh subagent review it, then update this file and `docs/PROGRESS.md`.

## Build and test

| What | Where | Command |
|---|---|---|
| Engine tests | `engine/` | `go vet ./... && go test ./...` (compare tests need `tofu` on the PATH) |
| Engine with the real AWS provider, no account | `engine/` | `INFRARIUM_TEST_PROVIDER=1 go test ./internal/api` (downloads the provider) |
| Types and unit tests | `desktop/` | `npm run check && npm test` |
| Real app, end to end | `desktop/` | `npm run build && npm run e2e` (Linux without a screen: `xvfb-run -a`) |
| Run the app | `desktop/` | `npm start` |
| 3D performance | `desktop/` | `npm run perf` (add `-- --short` for a quick look) |
| Windows folder that runs without installing, from any system | `desktop/` | `npm run portable -- windows`. For the owner's computer, put the new `out` as `resources/app/next`, then an empty `next.ready` |

`api/openapi.yaml` is the contract. After changing it: `go generate ./...` in `engine/`, and `npm run generate` in `api/`. CI rejects stale generated code.

**Do not start GitHub Actions without the owner's go-ahead.** The workflow has no automatic trigger; keep it that way. Schedule: one run at the end of each milestone, asked for each time (D-28).

An operation only a human may do is marked `x-human-only` in the contract and listed in `engine/internal/policy`; a test keeps them equal.
