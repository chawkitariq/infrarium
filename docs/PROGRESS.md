# Progress

**Current milestone: 3b, Bring what exists into code**, parts 1 and 2 of 3, on branch `milestone-1b`, which contains Milestones 1, 1b and 2. The owner put it before Milestone 3 (D-60). How it got here is in the Git history and in [DECISIONS](DECISIONS.md).

## State

| Milestone | State |
|---|---|
| 0 Design | Approved 2026-12-26 |
| 1 Import and view | Built and tested on Linux. Waiting for the owner to try it on Windows, run the performance test there, and approve |
| 1b One world, built with an agent | Built and tested on Linux, with the new interface the owner approved. Waiting for the owner to try it on Windows |
| 2 Simulate and cost | Built and tested on Linux, from the prototype the owner approved 2026-12-28. Waiting for the owner to try it |
| 3 A solid agent; a resource dropped and linked | Not started |
| 3b Bring what exists into code | Part 1, reading AWS and Cloudflare accounts, is built and tested on Linux with emulators. Part 2, writing the code with its proof, is built for AWS and tested the same way. Part 3, creating and changing for real from an approved preview, is not started |
| 4 Act with approval: apply, revisions, destroy, rollback | Not started |
| 5 Autonomy and rules | Not started |
| 6 Runner, health, repair, concurrency | Not started |
| 7 Custom experiences, restore, uninstall, packaging | Not started |

**Always as code**, decided by the owner 2026-12-28: see [the design](AS-CODE.md). Reading, comparing, the preview and writing the code of an AWS account are built.

## Needed from the owner

1. Connect a real AWS and Cloudflare account in the app: Add, then "AWS and Cloudflare accounts". It only reads.
2. In that AWS account, "Put in code". It needs OpenTofu (`winget install --exact --id=OpenTofu.Tofu`) and changes nothing real.
3. Try the app on the Windows computer (shortcut "Infrarium" on the desktop), and `Performance test.cmd` in its folder.
4. Approve Milestone 1b, or say what to change. The same for Milestone 2.
5. Then yes or no to one GitHub Actions run, for Milestones 1, 1b and 2 together.
6. Before the part of milestone 4 that configures servers: WSL on their Windows computer (D-53).

## What works today

Nothing real is created, changed or destroyed.

- **One world.** Places inside places, to any depth, with a summary at every level. AWS, Azure and Cloudflare code are read with the same words for networks, access and balancers. 3D, 2D and list; search, filters, keyboard; English and French.
- **Reading an account** of AWS or Cloudflare, with the sign-ins of this computer, through `aws` and `cf`. Two sign-ins to one account give one place. What is also in a compared project is drawn once, and a Cloudflare name leads to the AWS balancer that answers it. A missing tool or an ended sign-in says what to run.
- **Putting an AWS account in code.** OpenTofu writes, Infrarium corrects, and a plan proves that nothing would be created, changed or destroyed. What cannot be proven stays seen only, with the reason. A human keeps the code in a folder, with its Git history.
- **Bringing in what exists.** A folder of OpenTofu or Terraform code, read without running anything. Servers of the SSH configuration, which a human may ask what they are. Anything else drawn by hand.
- **A change, now and after.** An agent proposes, or a person creates by hand. The world shows both states, who else feels it, the cost each month, what opens to the internet, and the data lost. What the code of a compared project would do is shown the same way. A proposal can be refused; it cannot be carried out yet.
- **Costs** in the world, by place and by thing, from the public prices of AWS kept in the program, or the price a person gives. An unknown price is said, never counted as nothing. Currencies are never added together.
- **Common mistakes**, such as a database open to the internet or a single zone, and a cheaper kind of disk.
- **Comparing** a project with reality, in a private copy, after a human trusts it.
- **The agent of Infrarium.** One AI, a key and a model. It explains, points at things, and builds the description. The model that answers is shown. No limit of tokens unless the person sets one. The key stays in the system's store.
- **Other programs**, as an option: MCP over HTTP, or the command line, with the same 28 tools, limited to some places if wanted.
- **Who did what**, for everything, with undo of one change or a series.
- **Opening it.** On the owner's computer, one shortcut. A new version takes its place at the next opening (`desktop/scripts/start.cjs`), and the app says when one waits.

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
| A proposal shows its cost and consequences, goes out of date, keeps to an agent's places, and changes nothing | `engine/internal/api/changes_test.go` |
| Now has no trace of a change, and after has all of it | `desktop/src/simulation.test.ts` |
| Public prices are found for what the shop uses; own prices win | `engine/adapters/aws/costs_test.go`, `TestCosts` |
| Accounts: only questions are asked, no secret comes out, one place for two keys, an ended sign-in or a partial reading hides nothing, a key can be dropped, spaces are not mixed | `engine/internal/api/accounts_test.go` |
| What is in code and in an account is drawn once, and what was added to either copy follows | `TestCodeAndAccountAreDrawnOnce`, `TestOneRealThingHasOneName` |
| The real `aws` against the moto emulator, and the real `cf` against a stand-in, by hand | `TestReadEmulator`, with `INFRARIUM_TEST_AWS` and `INFRARIUM_TEST_AWS_ENDPOINT`, or `INFRARIUM_TEST_CF` |
| The code of an account holds imports only, no secret, and the same things as the reading. With the real `aws`, OpenTofu and provider 6.75.0 against moto, by hand | `engine/adapters/opentofu/write_test.go`, `engine/internal/api/code_test.go`, `TestWriteEmulator` |
| Data stored another way is set aside, never deleted | `TestDataOfAnotherSchemaIsSetAside` |

## Tried for real, and not

| | Tried | Not tried |
|---|---|---|
| Windows | The app opens and its engine answers. The owner used earlier versions, with Claude Code connected by MCP | The current interface, the key store, replacing a version, a real graphics card |
| macOS | | Everything |
| Agents by MCP | Claude Code, Codex and Gemini CLI by command, with a stand-in for the AI. Claude Code and Gemini CLI over HTTP | Antigravity; Codex over HTTP |
| The agent of Infrarium | With a stand-in | **A real key and a real model** |
| Clouds | The real AWS provider, without an account. `aws` 1.46 and `cf` 1.4.0 against emulators, on Linux | **A real account**, both tools on Windows, AWS CLI version 2, the real Azure provider, an S3 state |

## Limits

- Code is written for AWS only, in OpenTofu's language only. Cloudflare needs an API token for that, which is not asked for yet.
- A distribution of CloudFront with a secret header stays seen only, so that the secret is not written.
- Some kinds have no import in the AWS provider, such as a server's registration with a balancer: they stay seen only.
- The first writing downloads the AWS provider, about 180 MB compressed, which is then kept in Infrarium's private folder.
- Reading an account covers the usual services of AWS, not all of them: no IAM, Secrets Manager, CloudWatch, Step Functions or Redshift, for example. Nothing says yet what else an account holds.
- Each question starts the provider's program once, about 28 for each region. With 17 regions and 4 processors, on Linux, it took 2 min 15 s. The time on Windows is not known.
- A project whose code was never compared does not know its real names: with its account also read, things are drawn twice until it is compared.
- If a right to read is taken away for good, the older picture stays with its warning until the account is removed and connected again.
- What an account holds is as old as the last reading. It is read again only when asked.
- "The agent works in one space at a time" is enforced for changes, not for what it reads. An agent can be limited to a space.
- Every effect of a proposal is estimated from the known links: OpenTofu does not calculate it until the agent writes code (3b). Only what a compared project would do is calculated.
- Prices are of 2026-12-24, before tax and discount, and only for AWS. Azure, Cloudflare and servers have the price a person gives. What is paid by use, such as a bucket or a function, has no price.
- A load balancer is counted with 100 GB a month. Another amount can be asked through the API and the tools, not in the interface.
- What a change would cost by thing is not shown, only its total.
- Health, history and the timeline are not built. The app says so where they will appear.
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
- Milestone 2 was reviewed by a fresh subagent on 2026-12-28. Its 14 findings are fixed, with tests. The fixes themselves were not reviewed again.
- When code adds an access rule to something that already exists, the app says "To check": it does not work out which openings are new.
- The public address of a server is not in its cost. Paid database disks (io1, io2) have no price here.
- Replacing the version on Windows was never tried. If another program still uses `infrarium.exe`, such as an outside agent, the old version stays until the next opening.
