# Infrarium

AI agents create and run infrastructure through existing tools; people watch in a 3D/2D world.
**Start with [docs/PROGRESS.md](docs/PROGRESS.md).** Full brief: [docs/BRIEF.md](docs/BRIEF.md). Design: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md), [docs/CODE-OR-DIRECT.md](docs/CODE-OR-DIRECT.md).

## Safety rule

**Never create, change or destroy a real cloud or server resource without the owner's explicit approval for that action.** Use fixtures, mocks and the local emulator. Work with no real cloud credentials in the environment.

## Principles that are not negotiable

1. Agent first: every capability is in the API, MCP and CLI, not only the UI. Human-only operations are the listed exception.
2. No side effects: read-only at first; removal leaves everything running.
3. Never a single point of failure for deployed services.
4. One source of truth per resource: standard infrastructure code in the user's Git and state backend, or, when the person chose to manage it directly, the provider itself. Never Infrarium's record (D-46, D-47).
5. Store no credentials, only profile names and host aliases. An AI API key stays in the system's credential store; keep only a reference.
6. Simulate, with cost, before creating.
7. Idempotent operations, immutable revisions, extra care for databases and disks.
8. One writer per environment; outdated plans are rejected.
9. After a crash, inspect reality and make a new plan. Never replay.
10. Least privilege; no secrets in code, logs, prompts or database; tamper-evident audit.
11. Simulated, estimated, delayed and live data always look different.

The engine never calls an AI. Built-in agents run in a separate process with the same rights as external ones.

Policy is enforced in the engine, never by instructions to an agent. When an effect is unknown, ask (exact rule: D-12).

## Working rules

- One milestone at a time; stop and wait for approval after each.
- Read current official documentation before using a library, CLI or protocol.
- Tests with every feature. Run tests and the app before saying something works.
- State what is unfinished, simulated or untested.
- The stack is decided: ask before changing it. Check license and version before adding a dependency. No project license yet; do not add one.
- Do not commit provider icons.
- Nothing is published yet: no backward compatibility, no migrations, no leftovers (D-55). Remove what a decision replaces, in code and documents. Keep the owner's data when the schema does not change.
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
| Windows folder that runs without installing, from any system | `desktop/` | `npm run portable -- windows` |

`api/openapi.yaml` is the contract. After changing it: `go generate ./...` in `engine/`, and `npm run generate` in `api/`. CI rejects stale generated code.

**Do not start GitHub Actions without the owner's go-ahead.** The workflow has no automatic trigger; keep it that way. Schedule: one run at the end of each milestone, asked for each time (D-28).

An operation only a human may do is marked `x-human-only` in the contract and listed in `engine/internal/policy`; a test keeps them equal.
