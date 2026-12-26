# Progress

**Current milestone: 1, Import and view a project.** Started 2026-12-26 after the owner's go-ahead.

## State

| Milestone | State |
|---|---|
| 0 Design | Approved 2026-12-26 |
| 1 Import and view | In progress |
| 2 Simulate and cost | Not started |
| 3 Apply, revisions, destroy, rollback | Not started |
| 4 MCP, CLI, autonomy, rules | Not started |
| 5 Runner, health, repair, concurrency | Not started |
| 6 Custom experiences, restore, uninstall, packaging | Not started |

## Needed from the owner

1. Run the performance test on the Windows computer.

## Plan for Milestone 1

1. Repository skeleton and CI on three systems.
2. Performance test ([plan](PERFORMANCE-TEST.md)); stop if it fails.
3. First API contract, authenticated local engine, SQLite.
4. Static import, model, redaction tests.
5. Trusted import: `init` and `plan` in a private copy.
6. Shared layout, 2D view, then 3D view, inspection panel.
7. Acceptance: scene compared with fixtures; project tree, state and `plan` unchanged.
8. Independent review against the principles.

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
