# Progress

**Current milestone: 1b, One world, built with an agent.** Started 2026-12-26 after the owner's go-ahead, on branch `milestone-1b`.

## State

| Milestone | State |
|---|---|
| 0 Design | Approved 2026-12-26 |
| 1 Import and view | Built and tested on Linux. Waiting for the owner to try it on Windows, run the performance test there, and approve |
| 1b One world, built with an agent | Built and tested on Linux, with the new interface the owner approved. Waiting for the owner to try it on Windows |
| 2 Simulate and cost | Not started |
| 3 A solid agent; a resource dropped and linked | Not started. New since D-43 |
| 4 Act with approval: apply, revisions, destroy, rollback (was 3) | Not started |
| 4b Turn into code | Proposed |
| 5 Autonomy and rules (was 4) | Not started |
| 6 Runner, health, repair, concurrency (was 5) | Not started |
| 7 Custom experiences, restore, uninstall, packaging (was 6) | Not started |

Older sections below use the former numbers.

**Design only, 2026-12-28:** the owner asked to manage real resources as code or directly, and to turn one into the other. See [As code, or directly](CODE-OR-DIRECT.md). Proposed, no code written.

## Needed from the owner

1. Try the portable folder of Milestone 1b on the Windows computer, and run `Performance test.cmd` in it.
2. Say yes or no to one GitHub Actions run, for Milestones 1 and 1b together.
3. Approve Milestone 1b, or say what to change. Milestone 2 waits for that.
4. Ansible for the inside of servers, yes or no (D-53).
5. Which providers and servers they really use, to choose what comes first (D-54).

## Milestone 1b, part 1

- Places inside places, to any depth, with a summary at every level: `infrarium world`, `infrarium world PLACE`.
- Two clouds read with the same words for networks, access and balancers: AWS and Azure.
- Places, things and links described by a person or an agent. An agent that is not sure suggests; a human confirms.
- Any provider's connection instead of an AWS profile. Earlier databases are copied, then upgraded.

| Proof | Test |
|---|---|
| An office, a VPS and two clouds in one world, filed and moved without touching the folders | `TestOneWorldFromFourPlaces` |
| "Can the internet reach this server?" gives the right answer in both clouds | `engine/adapters/opentofu/dialect_test.go` |
| An unreadable project hides nothing | `TestOneUnreadableProjectHidesNothing` |
| Agents cannot confirm a suggestion | `TestAnAgentThatIsNotSureSuggests` |

## Milestone 1b, part 2

- The app opens on one world, where it was left. Each level shows its places and what is right inside; a place opens with a click, the wheel or the search.
- A menu with World and Settings. Agents and Changes appear when they work.
- Search at every level, a filter by project or provider, "See it all", closer and farther, and the keyboard: Ctrl K, `/`, `0`, `+`, `-`, Escape.
- English and French. A test keeps the French complete for the engine's words. **Notes about unreadable code, messages from OpenTofu and what tools tell an agent stay in English.**
- A sign for each kind of thing, the same for every provider.
- The place, view, filter and choice are kept between visits. The exact camera position is not.

| Proof | Test |
|---|---|
| Things stay inside their places at every level, and links end at the edge | `desktop/src/atlas.test.ts` |
| Four places, going in and up, search, filter, language, forgetting a source, in the real app | `desktop/e2e/app.test.ts` |
| Thousands of blocks with many places still take about 10 draw calls | `npm run perf` |

## Milestone 1b, part 3

- First launch: what Infrarium is, an example that opens with one click and saves nothing, then "Where is your infrastructure?".
- Three ways to add, side by side: a folder of code, servers from the SSH configuration, and anything else by hand. Unreadable code is explained, with its file and line, before it is added.
- A server is added without connecting. A human may then ask it what it is; the app shows the system's own question first. One fixed command that only reads is sent, through the computer's own `ssh`.
- Things added by hand can be renamed, moved, linked and removed from the panel.

| Proof | Test |
|---|---|
| Reading a server, against a real SSH server on this computer | `engine/adapters/ssh/look_test.go` |
| Only a human may connect, a refusal is explained, and the older answer is kept | `TestServersAreAskedOnlyByAHuman` |
| First launch, example, adding, linking and removing in the real app | `desktop/e2e/app.test.ts` |

## Milestone 1b, part 4

- An agent program gets its own access from Settings, limited to some places if wanted, and taken back at once. Its command holds an id, never a key.
- 21 tools, the same over MCP (`infrarium mcp`) and on the command line (`infrarium call`). An agent reads, explains who can reach what, points at things in the window, builds the description and asks the person.
- Programs are offered in alphabetical order with none chosen, plus "Other" with the usual MCP configuration.

| Proof | Test |
|---|---|
| Every operation has a tool, or is reserved to humans, or says why not | `TestEveryOperationHasATool` |
| An agent never sees or names what is outside its places | `TestAnAgentKeepsToItsPlaces`, `TestALimitFollowsItsPlace` |
| Every human-only operation is refused and written down; a removed agent stops at once | `TestAnAccessIsTakenBackAtOnce` |
| A neutral MCP client uses the real program, also after the engine restarts | `TestAnAgentOverMCP` |
| Connect, ask, point, answer and remove in the real app | `desktop/e2e/app.test.ts` |

Tried by hand on Linux with the real programs and a stand-in for the AI: Claude Code 2.1.358, Codex 0.180.0 and Gemini CLI 0.74.1 each took the command, started Infrarium and used a tool. Antigravity CLI is not tried: its download is blocked here. None was tried on Windows or macOS, or with a real AI.

## Milestone 1b, part 5

- A person gives an AI address and their own key, and asks questions beside the world. The answer names things with numbers that are also on the blocks.
- Claude, DeepSeek, Gemini, GPT and "Other" (any compatible address, also on this computer) are offered in alphabetical order. No provider and no model is chosen in advance. The models come from the provider's own list, or are typed.
- The agent has the same tools as others, minus the two that take a folder. It runs in its own process. It has no limit of tokens unless the person sets one, and shows the model that answers.
- The key goes to the system's store. On the command line: `connect-ai`, `ask-ai`, `models`, `save-key`, `forget-key`.

| Proof | Test |
|---|---|
| The same conversation in the three formats, with the reasoning given back | `TestTheSameConversationInEachFormat` |
| The key is never in the data folder, the page, the output or a prompt | `TestABuiltInAgentKeepsItsKeyToItself`, `desktop/e2e/app.test.ts` |
| The key does not follow a redirection, and only goes to its own address | `TestProblemsAreSaidWithoutTheKey`, `TestAKeyOnlyGoesWhereItWasGivenFor` |
| It stops at its limit, when asked, or when it turns in circles | `engine/internal/agent/agent_test.go` |
| A tool that was not offered is refused | `TestAToolThatWasNotOfferedIsRefused` |

**No provider was tried with a real key.** The system's key store was used for real on Linux with GNOME Keyring, not on Windows or macOS. Answers arrive in one piece, not word by word. The limit counts what the provider reports, so a limit at the provider is the only certain one.

## After the first try on Windows

The owner opened the app on Windows, and Claude Code connected over MCP there and answered one call. That is all that was tried on Windows.

- Sources kept by the Milestone 1 version had no places, so the world named them after the provider in the code, such as "null". The engine now reads such sources again when it starts. If their files are gone, it places them by their type.
- A folder that holds several projects says so and lists them. None is chosen for the person, and several can be added at once. Names that repeat show their directory.
- Everything done in Infrarium can be listed, for the whole or one element (`GET /v1/activity`, `infrarium activity`, tool `activity_list`). The app shows it for each element, under "Who did what", and the last call of each agent in the world.
- What an agent can write inside Infrarium is now said on screen: it adds code that it read at once, and suggests other additions, which a person confirms. Only a person removes them. The two tools that take a folder are not given to built-in agents or to agents limited to some places.

| Proof | Test |
|---|---|
| Old sources are placed, also without their files, and what was filed by hand stays | `TestWhatAnOlderVersionReadIsPlaced` |
| Who did what, to what and when, also for what is gone; an agent limited to some places does not see it | `TestActivitySaysWhoDidWhatToWhat` |
| Many projects in one folder | `TestAFolderOfManyProjects`, `desktop/e2e/app.test.ts` |

## The new interface

After trying Milestone 1b, the owner found its interface raw, overloaded and unclear. A design system and a 3D prototype were made, approved by the owner on 2026-12-26, then put into the app. The engine and the contract did not change for it.

- `desktop/src/ds/` holds every look and the 3D world, shared by the app and the prototype. See its [README](../desktop/src/ds/README.md).
- One bar on the left (World, Agents, Settings, and the tree of places), one way to add, one panel on the right, one command to search (Ctrl K). Technical details stay folded until asked for.
- "Right now" in the world says what waits for the person and what each agent did last. A question from an agent is answered beside what it is about.
- Three ways to look: simple, open to the Internet, and what needs a look.
- What is drawn by hand appears in its place while it is being named.
- The wheel zooms out from anywhere, whatever has the focus. It used to stop after a click on a place or a thing.

| Proof | Test |
|---|---|
| Every journey of Milestones 1 and 1b, in the real app | `desktop/e2e/app.test.ts` |
| Zooming out after a click made as a hand does it, and over a name | "the wheel zooms out again" in `desktop/e2e/app.test.ts` |
| Places, projects and environments stay apart, and every count is right | `desktop/src/atlas.test.ts` |
| No error, and nothing refused by the page's security policy, during all of it | "nothing went wrong" in `desktop/e2e/app.test.ts` |

Accounts, regions, networks, services and identities can no longer be drawn by hand in the app, to keep one short list. The command line and the API still accept them.

Not tested: the new interface on Windows or macOS, and on a real graphics card.

## The agent first

On 2026-12-27 the owner asked for the rest of the approved prototype, MCP over HTTP, one AI for the whole app, agents that build the infrastructure, then for the agent of Infrarium to be the central part (D-38 to D-42).

- An agent adds, links, changes, moves and removes what is described in Infrarium, up to 50 things at once. Everything it does has its author and can be undone, one change or a whole series.
- "Ask the agent" is the main button of the world, about the place or the element on the screen. What an agent says it is doing is shown on the element.
- The first launch asks for one AI and its key. Linking a program over MCP is optional and apart, in Settings. The Agents page shows work only, with the agent of Infrarium first.
- With only a program connected, its work and its questions appear in Infrarium, and "Ask the agent" offers to activate the agent of Infrarium.
- One family of AI for the app. Changing it takes back the access of agents of another family, after a warning.

| Proof | Test |
|---|---|
| Every kind of change by an agent, undone, redone, and refused after a later change | `TestAgentsBuildAndEverythingCanBeUndone` |
| Undoing works beside what comes from code, changes nothing when refused, and never puts a place inside itself | `TestUndoingBesideWhatComesFromCode` |
| Undoing never gives trust back | `TestTrustIsNotGivenBackByUndoing` |
| An agent limited to some places changes nothing elsewhere, and does not learn where the person looks | `TestAnAgentKeepsToItsPlaces` |
| The same over HTTP, with its key, and nothing without it | `TestAnAgentOverHTTP` |
| Building, seeing it work, undoing the series, and the two kinds of agent, in the real app | `desktop/e2e/app.test.ts` |

Claude Code and Gemini CLI really connected over HTTP, on Linux. For Codex only its settings were read; Antigravity was never tried. **The agent of Infrarium was never tried with a real key or a real model, nor on Windows.** Its harness is still small: no plan shown, no memory between conversations, no resuming, no cost in money, no answer word by word.

## Limits of Milestone 1b

- "Who can reach what" reads access rules only. It never proves a route or an address, and answers "not known" when a range of addresses may or may not include what is asked about.
- A thing filed by hand inside a network goes back to the top if the code stops naming that network. In a cloud or region, it stays where it was.
- An agent limited to some places still reads the folder path and connection names of a project that is in them.
- The page can choose one place for an agent; the command line can give several.
- Long conversations forget their oldest questions.

Not tested: a real Azure account, or a comparison with the real Azure provider. Azure subscriptions are found from the names Azure CLI saved.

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
| The scene has every resource of the shop, in the right place, with the right links | `engine/adapters/opentofu/static_test.go`, `desktop/src/atlas.test.ts`, `desktop/e2e/app.test.ts` |
| With the real AWS provider, the plan has the same 33 resources as the static reading | `TestCompareWithAWSProvider` |
| Project files, state and `tofu plan` are the same before and after | `TestCompareLeavesProjectStateAndPlanUnchanged` |
| A planted secret never reaches the interface or the database | `noSecrets` in `engine/internal/api/server_test.go`, `TestSensitiveValuesStayHidden` |
| The page cannot trust a project by itself | "no way out" in `desktop/e2e/app.test.ts` |

## Not built, simulated or untested

- **The app on Windows and macOS is unconfirmed.** The owner chose to leave GitHub Actions out of this milestone. In the last run before that, the engine passed on both except one test, and the app test stopped early on both. The two causes were reproduced and fixed on Linux: a temporary folder reached through a link, and names hidden in a small window. The fixes have not run on Windows or macOS.
- The same run could not take a screenshot on GitHub's Linux machine. That cause is not known; it does not happen in our own Linux environment.
- The real AWS provider test passed on GitHub on all three systems, after the review fixes. It cannot run in our own environment, which cannot reach the provider registry, so the small fix made since then was only tested without it.
- The portable Windows folder is made on Linux and has never been opened on Windows.

- Health, cost, history, changes and the timeline are not built. The app says so where they will appear.
- "Exists" comes from OpenTofu's comparison. It is as old as that comparison, not live.
- Never tested against a real AWS account or an S3 state backend: no credentials are used in development.
- Plain-language names and placement cover common AWS and Azure types. Other resources appear as "other", outside the network.
- Modules from a registry or Git are not downloaded by the static reading; a note says so, and comparing shows them.
- A module kept outside the chosen folder cannot be read or compared: choose the parent folder.
- Values the static reading cannot compute are shown as unknown. When that affects how many there are, where something is, or who can reach it, a note says so.
- Trust covers the providers, modules, external programs and provisioners named in the code. If a script they call changes, or a remote module without a fixed version, you are not asked again.
- Projects that plan in a remote service (`cloud` or `remote` backend) are refused, because comparing could start work there.
- Code that uses absolute paths, such as `abspath(path.root)`, can look changed, because comparing works in a private copy.
- State kept outside the chosen folder with a relative path is refused with an explanation.
- `*.tf.json` and override files are not read before comparing. A note says so.
- Electron's unused features are not switched off yet ("fuses" in the architecture). That belongs to packaging, Milestone 6.
- The Windows folder is not signed and is for testing only. Third-party notices must be collected before anything is published.

## Known limits

- 3D performance on real macOS and Linux machines is untested: the owner has Windows only.
- The crash experiments used OpenTofu 1.13.13 on Linux with built-in resources and local state. Not tested yet: a real provider, an S3 backend, Windows, macOS.
- Graceful interruption of `tofu` is untested: my attempt was inconclusive.
- The cloud environment used for this session blocks `registry.opentofu.org`. Provider downloads there need the host allowed; otherwise those tests run only in CI or on the owner's machine.
- Process isolation for planning, and detached runs under systemd, launchd and Windows services, are designed but unproven.
- Performance thresholds are proposals.
- Infracost v2: what a scan sends is not confirmed.

- GitHub Actions starts by hand only, with the owner's go-ahead. It must be on the main branch before the button appears.

## Log

- 2026-12-26: Milestone 0 documents written; stack versions and licenses checked.
- 2026-12-26: owner decided D-06, first the user's own agent program, then widened to both: external agents by MCP or CLI, and built-in agents with the user's AI API key. Architecture, data model, threat model, stack and stories updated. This part has not been independently reviewed.
- 2026-12-26: owner decided D-07, built-in estimator with Infracost optional, then the four price sources in order.
- 2026-12-26: independent review by a fresh subagent, 15 findings, all addressed in the documents. The main ones: Git and ordinary code could bypass protected mode, repairs without code change were impossible, backups were not enforced. The corrected version has not had a second review.
- 2026-12-26: owner approved the design and the desktop wireframes; Milestone 1 started.
- 2026-12-26: Milestone 1 built: engine, command line, desktop app, tests on Linux.
- 2026-12-26: independent review of Milestone 1 by a fresh subagent: 20 confirmed findings. The main ones: the page could trust a project without the system's question, comparing could miss the real state or create a workspace, some unknown values were shown as facts, and sensitive values could leak through `for_each`. All fixed, each with a test in `review_test.go`, `server_test.go` or `app.test.ts`, except switching off Electron's unused features (Milestone 6) and absolute paths, both listed above. The corrected version has not had a second review.
- 2026-12-26: after trying the app, the owner asked for one global view, no provider or AI favoured, infrastructures inside infrastructures, a guided start and a menu (D-29 to D-33), and gave the go-ahead for Milestone 1b.
- 2026-12-26: Milestone 1b built. Independent review by a fresh subagent: 17 confirmed findings and 4 suspicions, all fixed with tests except where listed here. The main ones: "who can reach what" could promise a way that a rule blocks, or deny one that an address range allows; a Deny for another protocol hid an open port in Azure; an agent limited to some places could read notes about others, or see more after a project moved; and the command to connect an agent lost its `--` in PowerShell, which was reproduced and fixed with a real PowerShell on Linux. The corrected version has not had a second review.
- 2026-12-26: the owner approved the new design, with Base UI and Lucide (D-37). It replaced the interface of Milestone 1b, and the automatic journeys were rewritten for it. They found a list of choices hidden behind its own window, fixed.
- 2026-12-26: independent review of the new interface by a fresh subagent: 20 findings, 19 fixed and one kept as a choice (drawing fewer kinds by hand, above). The main ones: "Ask about this" did not tell the agent what "this" was, a planned value looked like the present one, and a rule or a network that differs from the code was not signalled in the world. The corrected version has not had a second review.
- 2026-12-27: the owner made agents the way to build the infrastructure, then the agent of Infrarium the central part, with MCP as an option (D-38 to D-42). They then chose simulation and cost as the next milestone, before a more solid agent (D-43).
- 2026-12-27: independent review of these additions by a fresh subagent: 13 findings, all addressed, one of them only in the help text (undoing a person's change from the command line). The main ones: undoing was refused almost everywhere once something was attached to a place read from code, and a refused undo could still bring a project back. The corrected version has not had a second review.
