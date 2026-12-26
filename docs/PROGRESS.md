# Progress

**Current milestone: 1, Import and view a project.** Started 2026-12-26 after the owner's go-ahead.

## State

| Milestone | State |
|---|---|
| 0 Design | Approved 2026-12-26 |
| 1 Import and view | Built. Waiting for the performance test on Windows and the owner's approval |
| 2 Simulate and cost | Not started |
| 3 Apply, revisions, destroy, rollback | Not started |
| 4 MCP, CLI, autonomy, rules | Not started |
| 5 Runner, health, repair, concurrency | Not started |
| 6 Custom experiences, restore, uninstall, packaging | Not started |

## Needed from the owner

1. Run the performance test on the Windows computer.

## What Milestone 1 can do

- Find OpenTofu and Terraform projects and their environments in a folder.
- Read them without running anything, and show them as a 3D world, a 2D map and a list.
- Show details, possible traffic paths, and who can reach what.
- After a human trusts the project, compare it with what exists, in a private copy.
- Do the same from the command line, through the same authenticated local API.

## Acceptance test

"The scene matches the code; `tofu plan` is unchanged."

| Proof | Test |
|---|---|
| The scene has every resource of the shop, in the right place, with the right links | `engine/adapters/opentofu/static_test.go`, `desktop/src/layout.test.ts`, `desktop/e2e/app.test.ts` |
| With the real AWS provider, the plan has the same 33 resources as the static reading | `TestCompareWithAWSProvider` |
| Project files, state and `tofu plan` are the same before and after | `TestCompareLeavesProjectStateAndPlanUnchanged` |
| A planted secret never reaches the interface or the database | `noSecrets` in `engine/internal/api/server_test.go` |

## Not built, simulated or untested

- Health, cost, history, agents, changes and the timeline are not built. The app says so where they will appear.
- "Exists" comes from OpenTofu's comparison. It is as old as that comparison, not live.
- Never tested against a real AWS account or an S3 state backend: no credentials are used in development.
- Plain-language names and placement cover common AWS types. Other resources appear as "other", outside the network.
- Modules from a registry or Git are not downloaded by the static reading; a note says so, and comparing shows them.
- A module kept outside the chosen folder cannot be read or compared: choose the parent folder.
- Values the static reading cannot compute are shown as unknown and noted.
- The Windows folder is not signed and is for testing only. Third-party notices must be collected before anything is published.

## Known limits

- 3D performance on real macOS and Linux machines is untested: the owner has Windows only.
- The crash experiments used OpenTofu 1.13.13 on Linux with built-in resources and local state. Not tested yet: a real provider, an S3 backend, Windows, macOS.
- Graceful interruption of `tofu` is untested: my attempt was inconclusive.
- The cloud environment used for this session blocks `registry.opentofu.org`. Provider downloads there need the host allowed; otherwise those tests run only in CI or on the owner's machine.
- Process isolation for planning, and detached runs under systemd, launchd and Windows services, are designed but unproven.
- Performance thresholds are proposals.
- Infracost v2: what a scan sends is not confirmed.

## Log

- 2026-12-26: Milestone 0 documents written; stack versions and licenses checked.
- 2026-12-26: owner decided D-06, first the user's own agent program, then widened to both: external agents by MCP or CLI, and built-in agents with the user's AI API key. Architecture, data model, threat model, stack and stories updated. This part has not been independently reviewed.
- 2026-12-26: owner decided D-07, built-in estimator with Infracost optional, then the four price sources in order.
- 2026-12-26: independent review by a fresh subagent, 15 findings, all addressed in the documents. The main ones: Git and ordinary code could bypass protected mode, repairs without code change were impossible, backups were not enforced. The corrected version has not had a second review.
- 2026-12-26: owner approved the design and the desktop wireframes; Milestone 1 started.
- 2026-12-26: Milestone 1 built: engine, command line, desktop app, tests on three systems.
