# Progress

**Current milestone: 1b, One world, built with an agent**, on branch `milestone-1b`. It contains Milestone 1. How it got here is in the Git history and in [DECISIONS](DECISIONS.md).

## State

| Milestone | State |
|---|---|
| 0 Design | Approved 2026-12-26 |
| 1 Import and view | Built and tested on Linux. Waiting for the owner to try it on Windows, run the performance test there, and approve |
| 1b One world, built with an agent | Built and tested on Linux, with the new interface the owner approved. Waiting for the owner to try it on Windows |
| 2 Simulate and cost | Not started |
| 3 A solid agent; a resource dropped and linked | Not started |
| 4 Act with approval: apply, revisions, destroy, rollback | Not started |
| 4b Turn into code | Proposed |
| 5 Autonomy and rules | Not started |
| 6 Runner, health, repair, concurrency | Not started |
| 7 Custom experiences, restore, uninstall, packaging | Not started |

**Design only, 2026-12-28:** the owner asked to manage real resources as code or directly, and to turn one into the other. See [As code, or directly](CODE-OR-DIRECT.md). Proposed, no code written.

## Needed from the owner

1. Try the app on the Windows computer (shortcut "Infrarium" on the desktop), and `Performance test.cmd` in its folder.
2. Approve Milestone 1b, or say what to change. Milestone 2 waits for that.
3. Then yes or no to one GitHub Actions run, for Milestones 1 and 1b together.
4. Ansible for the inside of servers, yes or no (D-53).
5. Which providers and servers they really use, to choose what comes first (D-54).

## What works today

Nothing real is created, changed or destroyed.

- **One world.** Places inside places, to any depth, with a summary at every level. AWS and Azure code are read with the same words for networks, access and balancers. 3D, 2D and list; search, filters, keyboard; English and French.
- **Bringing in what exists.** A folder of OpenTofu or Terraform code, read without running anything. Servers of the SSH configuration, which a human may ask what they are. Anything else drawn by hand.
- **Comparing** a project with reality, in a private copy, after a human trusts it.
- **The agent of Infrarium.** One AI, a key and a model. It explains, points at things, and builds the description. The model that answers is shown. No limit of tokens unless the person sets one. The key stays in the system's store.
- **Other programs**, as an option: MCP over HTTP, or the command line, with the same 21 tools, limited to some places if wanted.
- **Who did what**, for everything, with undo of one change or a series.
- **Opening it.** On the owner's computer, one shortcut. A new version takes its place at the next opening (`desktop/scripts/start.cjs`).

| Proof | Test |
|---|---|
| Every journey, in the real app, without an error or anything refused by the page's security policy | `desktop/e2e/app.test.ts` |
| The scene has every resource, in the right place, with the right links | `engine/adapters/opentofu/static_test.go`, `desktop/src/atlas.test.ts` |
| Files, state and `tofu plan` are the same before and after | `TestCompareLeavesProjectStateAndPlanUnchanged` |
| With the real AWS provider, the plan has the same 33 resources as the static reading | `TestCompareWithAWSProvider` |
| An office, a VPS and two clouds in one world, without touching the folders | `TestOneWorldFromFourPlaces` |
| "Can the internet reach this server?" is right in both clouds | `engine/adapters/opentofu/dialect_test.go` |
| An unreadable project hides nothing; a folder of many projects says so | `TestOneUnreadableProjectHidesNothing`, `TestAFolderOfManyProjects` |
| Reading a server, against a real SSH server on this computer; only a human may connect | `engine/adapters/ssh/look_test.go`, `TestServersAreAskedOnlyByAHuman` |
| Every operation has a tool, is reserved to humans, or says why not | `TestEveryOperationHasATool` |
| Every human-only operation is refused and written down; a removed agent stops at once | `TestAnAccessIsTakenBackAtOnce` |
| An agent never sees, names or changes what is outside its places | `TestAnAgentKeepsToItsPlaces`, `TestALimitFollowsItsPlace` |
| Every kind of change by an agent, undone, redone, and refused after a later change | `TestAgentsBuildAndEverythingCanBeUndone`, `TestUndoingBesideWhatComesFromCode` |
| Undoing never gives trust back | `TestTrustIsNotGivenBackByUndoing` |
| A neutral MCP client uses the real program, over HTTP and by command | `TestAnAgentOverHTTP`, `TestAnAgentOverMCP` |
| The same conversation in the three AI formats | `TestTheSameConversationInEachFormat` |
| The key is never in the data folder, the page, the output or a prompt, and only goes to its own address | `TestABuiltInAgentKeepsItsKeyToItself`, `TestAKeyOnlyGoesWhereItWasGivenFor` |
| A planted secret never reaches the interface or the database | `noSecrets` in `engine/internal/api/server_test.go`, `TestSensitiveValuesStayHidden` |
| Thousands of blocks take about 10 draw calls | `npm run perf` |
| A new version replaces the current one, and a stop halfway leaves a whole one | `desktop/scripts/start.test.ts` |
| Data stored another way is set aside, never deleted | `TestDataOfAnotherSchemaIsSetAside` |

## Tried for real, and not

| | Tried | Not tried |
|---|---|---|
| Windows | The app opens and its engine answers. The owner used earlier versions, with Claude Code connected by MCP | The current interface, the key store, replacing a version, a real graphics card |
| macOS | | Everything |
| Agents by MCP | Claude Code, Codex and Gemini CLI by command, with a stand-in for the AI. Claude Code and Gemini CLI over HTTP | Antigravity; Codex over HTTP |
| The agent of Infrarium | With a stand-in | **A real key and a real model** |
| Clouds | The real AWS provider, without an account | A real account, the real Azure provider, an S3 state |

## Limits

- Health, cost, history, changes and the timeline are not built. The app says so where they will appear.
- "Exists" comes from OpenTofu's comparison. It is as old as that comparison, not live.
- Plain-language names and placement cover common AWS and Azure types. Other resources appear as "other", outside the network.
- Modules from a registry or Git are not downloaded by the static reading; a note says so, and comparing shows them.
- A module kept outside the chosen folder cannot be read or compared: choose the parent folder.
- Values the static reading cannot compute are shown as unknown. When that affects how many there are, where something is, or who can reach it, a note says so.
- Trust covers the providers, modules, external programs and provisioners named in the code. If a script they call changes, or a remote module without a fixed version, you are not asked again.
- Projects that plan in a remote service (`cloud` or `remote` backend) are refused, because comparing could start work there.
- Code that uses absolute paths, such as `abspath(path.root)`, can look changed, because comparing works in a private copy.
- State kept outside the chosen folder with a relative path is refused with an explanation.
- `*.tf.json` and override files are not read before comparing. A note says so.
- Electron's unused features are not switched off yet ("fuses" in the architecture). That belongs to packaging, Milestone 7.
- The Windows folder is not signed and is for testing only. Third-party notices must be collected before anything is published.
- 3D performance on real macOS and Linux machines is untested: the owner has Windows only.
- The crash experiments used OpenTofu 1.13.13 on Linux with built-in resources and local state. Not tested yet: a real provider, an S3 backend, Windows, macOS.
- Graceful interruption of `tofu` is untested: the attempt was inconclusive.
- The cloud environment used for this session blocks `registry.opentofu.org`. Provider downloads there need the host allowed; otherwise those tests run only in CI or on the owner's machine.
- Process isolation for planning, and detached runs under systemd, launchd and Windows services, are designed but unproven.
- Performance thresholds are proposals.
- Infracost v2: what a scan sends is not confirmed.
- GitHub Actions starts by hand only, with the owner's go-ahead. It must be on the main branch before the button appears.
- "Who can reach what" reads access rules only. It never proves a route or an address, and answers "not known" when a range of addresses may or may not include what is asked about.
- A thing filed by hand inside a network goes back to the top if the code stops naming that network. In a cloud or region, it stays where it was.
- An agent limited to some places still reads the folder path and connection names of a project that is in them.
- The agent of Infrarium shows no plan, keeps no memory between conversations, does not resume, and answers in one piece. That is Milestone 3.
- Its count of tokens is what the provider reports. Only a limit at the provider is certain.
- Notes about unreadable code, messages from OpenTofu and what tools tell an agent stay in English.
- The latest interface and the replacement of versions were not reviewed by a fresh subagent. Milestone 1b was, before that.
