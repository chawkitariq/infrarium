# Architecture

Status: **approved** 2026-12-26 (Milestone 0), then updated with the decisions made since.
Companions: [data model](DATA-MODEL.md), [threat model](THREAT-MODEL.md), [stack](STACK.md), [stories](STORIES.md), [performance test](PERFORMANCE-TEST.md), [decisions](DECISIONS.md), [as code or directly](CODE-OR-DIRECT.md) (proposed 2026-12-28).

## 1. Shape

One Go executable, `infrarium`, plays every non-visual role. The desktop app is a client of it.

```
Agent of Infrarium (your AI key or a local model) ┐
Desktop app (Electron) ───────────────────────────┼─ HTTP + WebSocket ─> ENGINE ─> adapters ─> tofu, cloud CLIs, ssh ─> infrastructure
Terminal ────────────────────────> infrarium ... ─┤                        │
Option: Claude Code, Codex, ... ──MCP over HTTP───┘                        │
                                                                           └─ SQLite: journal, audit, rules, approvals
```

| Command | Role |
|---|---|
| `infrarium engine` | Long-running engine. The same binary is the **runner** when installed on a server. |
| `infrarium agent` | The agent of Infrarium, the main way to work ([D-42](DECISIONS.md)). A separate process using the user's AI API key. A client of the engine with no extra rights. |
| `infrarium mcp` | For a program that cannot use MCP over HTTP, which the engine serves itself. A thin stdio MCP server started by that program. It forwards to the engine and holds no logic or rights of its own. |
| `infrarium <verb>` | CLI, one client of the same API. `--json` on every command. |

**Agent-first rule.** A capability is added to `api/openapi.yaml` first, then exposed by MCP, CLI and UI. A CI test compares the three surfaces and fails when one is missing. The deliberate exceptions are **human-only operations**, flagged as such in the contract:

> approve · change autonomy, budget or ceiling · add or change an AI key, provider or AI spending limit · enter or confirm a price · accept rules · boost · resume after stop · "interrupt now" · trust a project · enable changes on an environment · accept a provisioner, `external` source, module or provider · lift an Auditor block · release a lock that is not ours · hand an environment to a runner · switch between simple and protected mode · change the engine's own cloud identity

The engine refuses them to any agent token, on every surface: API, CLI and MCP. In protected mode each needs a fresh passphrase. CI checks the refusals as well as the parity. Agents use one tool, `human_request`, to ask for any of them.

### Where it runs

- **Local engine**: listens on `127.0.0.1` and works while the computer is on. In simple mode it runs as the user; in protected mode, as a system service under its own OS account.
- **Runner**: the same engine as a system service on a server the user owns. It also listens on loopback only. The desktop reaches it through an SSH tunnel built from the user's own SSH config, so there is no new open port or certificate to manage.
- **One governing engine per environment.** Autonomy and approvals live in one place. Moving an environment to a runner is an explicit handover; the old engine becomes read-only for it. If two engines act anyway, the state lock and the stale-plan check still protect the infrastructure.

**Open, to settle before Milestone 6:** how the desktop app first obtains its token from a runner. The SSH tunnel proves access to the server, not which human is asking, so the pairing step still has to be designed.

### Where credentials come from

This concerns cloud and Git access; the AI key is covered in section 5. We store none, so each setup relies on something the user or cloud already manages.

| Setup | AWS | Git | When it expires |
|---|---|---|---|
| Local, simple | User's profiles | User's Git setup | Pause the environment, ask the user to sign in |
| Local, protected | Profiles configured by the user **inside the engine's account** | Deploy key created there by the user | Same |
| Runner on AWS | Instance role | Deploy key limited to the repository | Renewed by AWS |
| Runner elsewhere | User-managed profile, or IAM Roles Anywhere | Same | Pause, open an incident |

In the protected and runner setups, a credential does exist in the engine's OS account. It is placed there by the user with standard tools, and Infrarium only knows its name. I read principle 5 as allowing this; it is listed as [D-16](DECISIONS.md). Exact setup steps for the three systems are Milestone 5 work.

## 2. Inside the engine

| Package | Responsibility | Must not |
|---|---|---|
| `api` | HTTP, WebSocket, authentication, generated types | Decide anything |
| `model` | Things, links, events, provenance | Name AWS or OpenTofu |
| `change` | Change lifecycle, queue, one writer per environment | Run a tool directly |
| `policy` | Classification, autonomy, rules, budget, stop | Call an LLM |
| `journal` | Write-ahead journal, hash-chained audit log | Store secrets |
| `exec` | Start, supervise and re-attach to external tools | Build shell strings (argument arrays only) |
| `adapters/*` | OpenTofu, AWS CLI, SSH, cost, rehearsal | Be imported by the core packages |
| `views` | Versioned view files, UI intents | Grant rights |

### Adapters

An adapter registers a name and any of five capabilities. The core asks "who can plan this?", never "is this AWS?".

```go
type Detector interface { Detect(ctx, Workspace) ([]Candidate, error) }        // what is here?
type Reader   interface { Read(ctx, Target) (Graph, error) }                   // things and links
type Planner  interface { Plan(ctx, Target, Intent) (Plan, error) }            // proposed difference
type Actor    interface { Act(ctx, ApprovedPlan, EventSink) (Result, error) }  // only with an engine-issued ticket
type Observer interface { Observe(ctx, Target, EventSink) error }              // health and drift
```

`ApprovedPlan` can only be constructed by `change` after `policy` has allowed it. An adapter therefore cannot act on an unapproved plan by mistake. An architecture test forbids core packages from importing adapters.

| v1 adapter | detect | read | plan | act | observe |
|---|:-:|:-:|:-:|:-:|:-:|
| OpenTofu / Terraform | yes | yes | yes | yes | drift |
| Cloud command line, one per provider | connections | yes | | database and disk snapshots, server restart | health, metrics |
| SSH | host aliases | basic facts | | | reachability |
| Cost | | | estimate | | |
| Rehearsal | | | rehearse | | |

**Proposed for managing directly** ([design](CODE-OR-DIRECT.md)): each cloud's own command line and SSH gain *read* for resources that have no code, then *plan* and *act* for a catalogue of known actions. CloudFormation, Bicep and Ansible become adapters like the others. The interfaces above do not change: a direct plan is a `Plan` whose effects say whether they are calculated, estimated or unknown.

Adapters are compiled in for v1. Out-of-process plugins are left for the marketplace stage.

## 3. The life of a change

Every modification, from any client, follows this one path.

```
draft → planned → simulated → decided ─┬─> queued → backing_up → applying → verifying → succeeded
                                       ├─> awaiting_approval ─(human)─> queued
                                       └─> blocked
any state before backing_up → superseded | cancelled | planned (replan, when outdated)
applying | verifying → failed | needs_reconcile
```

1. **Draft.** Two types, and a third proposed:
   - *Code change*: a commit on branch `infrarium/<change-id>`.
   - *Operation without code change*: restart, or replace named resources (`-replace`). The addresses are part of the fingerprint and the revision. Without this type, replacing a failed server would produce an empty plan.
   - *Direct change* (proposed): actions through a provider's tool or SSH, on resources not managed by code. It follows every step below; [what differs](CODE-OR-DIRECT.md#6-recording) is listed apart.
2. **Plan** in a private copy, producing a saved plan. Differences that existed *before* the change (drift) are shown separately, and are not included silently.
3. **Simulate.** Cost, design checks and optional rehearsal run on the plan.
4. **Decide.** Policy classifies each resource change (section 4). Decisions are recorded with the reason.
5. **Approve**, if needed. Approval binds to a fingerprint: plan digest, commit, state lineage and serial, rule-set version, estimated cost. If any part changes, the approval is void, with one exception. An approved change whose plan became outdated is planned again; if the resource actions, commit and rules are identical and the cost is no higher, the approval still holds, for up to 24 hours. So an approval given in the morning for last night's request works. Destroying requires typing the environment name.
6. **Queue.** One writer per environment. Unrelated environments run in parallel. Waiting for an approval does not hold the writer slot.
7. **Re-check** right before applying: fingerprint, stop button, rules, budget and ceiling, plan age (default 1 hour).
8. **Back up**, when data would be deleted. The snapshot must be *reported complete* before the apply may start, and its reference goes in the revision. If a resource has no backup method (bucket contents, for example), a human is asked, **even in Full access**.
9. **Apply** the saved plan, exactly. Never a fresh implicit plan.
10. **Verify.** The change's own resources must have converged, no *new* difference may appear compared with the baseline, and health checks must pass. Requiring a fully empty plan would fail on many real projects, which have permanent small differences.
11. **Record** the revision and advance the *applied* reference (below).

**Git.** The engine works in its **own clone**. It never moves a branch the user has checked out. One reference per environment, `infrarium/applied/<environment>`, marks the code that matches the infrastructure. Every new change starts from it and brings in the user's newer commits, which then show up in the plan. Without this, a change based on an unmerged main branch would plan to destroy what was just created. Merging into the main branch is offered to the user, or done through a pull request; until then the UI shows "main is behind the infrastructure". A project can choose "merge before apply" instead.

**Failed verification.** The engine plans a return to the previous revision. It runs that plan only if it touches stateless resources alone and policy allows it. Otherwise it asks.

**Idempotence.** Clients send an idempotency key. The same request returns the same change. An empty plan ends as `succeeded` with "nothing to do" and creates no revision.

### Crash recovery

I tested OpenTofu 1.13.13 directly with built-in resources and local state, because this is where a wrong assumption does the most harm.

These results are for Linux, local state and built-in resources. A real provider with an S3 backend must be tested on the emulator **before** the Milestone 4 design is considered settled.

| Experiment | Observed | Consequence for the design |
|---|---|---|
| `kill -9` on `tofu apply` after one of three resources was created | State was still empty: **the created resource was forgotten** | A real cloud resource would be orphaned. State alone is not enough to recover. |
| Re-apply the old saved plan after that crash | **Accepted**, and all three resources were created again | A real run could create duplicates. OpenTofu's own stale check does not cover this case. |
| Apply a second plan made before the first was applied | Rejected: "Saved plan is stale" | A useful second barrier, not the only one. |
| Edit the code after planning, then apply the saved plan | Applied the old intent without a warning | The fingerprint must include the commit. |
| Kill the parent process while `tofu` runs in its own session, writing events with `-json-into` | `tofu` finished, state was complete, the event file was complete | The engine can die without damaging an apply. |
| Repeat after success | "No changes", exit code 0 | Basis for the idempotence test. |

The source sets a default of 20 seconds between intermediate state saves, which explains the first row.

Resulting design:

- `tofu` runs **detached** from the engine, writing JSON events to a private file. A separate session is not enough for a system service: by default systemd stops every process of the service with it. On Linux each apply therefore gets its own transient unit; Windows and macOS need their equivalents, still to be tested. "Restart the service during an apply" is a required test. The journal records the intent *before* starting it, then process id, process start time and boot id.
- On start, the engine lists unfinished operations. If the tool is still alive, it re-attaches and follows the file. It never starts a second one.
- If the tool also died, the environment becomes `needs_reconcile` and the old plan is **permanently invalid**. The engine compares three sources: event file (what started and completed, with ids), state, and read-only cloud queries.
- Created but missing from state: propose an `import`. Started with unknown result: search the cloud by type, planned name, network and creation time, using CloudTrail events where readable. This can be inconclusive, and then a human decides. Tagging resources with the change id would make it reliable, but modifies the user's resources, so it is opt-in.
- A leftover state lock is released only if its id is the one we journaled *and* that process is proven dead. Otherwise a human decides.
- Then, and only then, make a new plan.

The **stop button** prevents new work immediately. By default a running apply is allowed to finish, because killing it causes the orphan problem above. The human may choose "interrupt now", which asks the tool to stop gracefully. *Untested so far on all three systems; it is a Milestone 4 test.*

## 4. Policy engine

Deterministic Go code. No LLM output can turn a "no" into a "yes".

**Order of evaluation, first refusal wins:** stop → hard cost ceiling → Auditor block → user rules → human-only operations → autonomy level with any active boost, including the monthly budget → allow or ask.

**Starting point.** An imported environment is **read-only** until a human enables changes. It then starts at Automatic, the brief's default, once a budget is set. Setup recommends protected mode and explains the difference.

- Each planned resource change is mapped to one or more rows of the autonomy table. **The strictest result decides the whole change.** Agents are encouraged to split changes so safe parts are not held back.
- **A direct change** uses the same table. Only a known action whose effect was fully computed counts as known. A free command always asks a human, even in Full access ([D-49](DECISIONS.md), proposed).
- **Unknown means ask** in Strict and Automatic. In Full access, an unknown is allowed unless it could delete data or break the hard ceiling. A missing price, or an AI-researched one nobody confirmed, cannot prove the ceiling holds, so it asks.
- **Replacing** a stateful resource (database, disk, bucket, key) counts as deleting data. "Replace a failed server" applies only to resources classified stateless, with an observed failure.
- **Opening or closing** is computed by comparing the allowed traffic before and after. If the engine cannot prove that the result is a subset, it is treated as opening.
- **IAM** is not in the brief's table. Proposal: treat it like network and security. Reducing rights is "closing"; anything else is "opening". Full access could then extend IAM rights alone, except for the engine's own identity and its limits, which are always human-only.
- **Budget** is a monthly limit per environment, checked against the estimate after the change. Full access also needs a human-set **hard ceiling**, otherwise it cannot be switched on.
- **Boosts** raise the level for a stated scope and time, are issued by a human, and end automatically, including after a restart.

**User rules** are text files in the repository (`infrarium/rules.yaml`), with a small fixed vocabulary, plus the original sentence for humans:

```yaml
- id: db-private
  says: "Never open the database to the internet"
  deny: { reachable: { from: internet, to: { role: database } } }
```

An agent may draft or edit this file, but the engine enforces the last version **a human accepted**, identified by its hash. Changing the file alone changes nothing.

### Autonomy modes and what they really guarantee

| | Simple mode | Protected mode |
|---|---|---|
| Engine runs as | The user | A separate OS account, or a runner |
| Agent can reach privileged credentials | **Yes**, if it has a terminal | No |
| Rules are | **Advisory**, and the UI says so permanently | Enforced |
| Approval proof | Click in the app | Passphrase known to the human, checked by the engine |
| Code executed while planning | As the user | Isolated low-privilege process; see [threat model, part B](THREAT-MODEL.md#b-code-that-runs-during-planning) |

Simple mode cannot be made secure: an agent with a terminal under the user's account can do whatever the user can, including imitating the app. The product must never imply otherwise. Details in the [threat model](THREAT-MODEL.md).

## 5. Agents

The agent inside Infrarium is the **central part** of the platform: it builds, links and changes the infrastructure at the person's request ([D-42](DECISIONS.md)). A program of the person, over MCP, is a secondary option. Both have the same tools and obey the same policy engine ([D-06](DECISIONS.md)).

Being central gives it no more rights, and two things follow. It must never be a single point of failure: without a key, with no network or at its limit, everything can still be seen, drawn by hand, undone and stopped. And its harness (context, planning, memory, limits, interruption and resuming) is core work, not an accessory. What exists of it is listed under "As built" below.

| | External agents | Built-in agents |
|---|---|---|
| Examples | Any program that speaks MCP, such as Claude Code, Codex or Gemini CLI | An agent inside Infrarium, using the user's own AI API key |
| Connects through | MCP or CLI | The same API, with an agent token |
| Who runs the AI | The user's own program and account | A separate `infrarium agent` process, calling the AI provider |
| Has a terminal | Often | **No.** Only Infrarium's tools |
| Works while the computer is off | If installed and signed in on the runner | Yes, on the runner |
| Milestone | 1b for what is described, 4 to act on what is real | 1b for what is described, 4 to act on what is real, 5 unattended |

**The engine itself never calls an AI.** `infrarium agent` is the same executable started as another process. It is an ordinary client of the engine: it cannot approve, change a level or reach cloud credentials. An AI failure, a bad answer or a missing key therefore never blocks the engine, the rules or the deterministic repairs.

- **AI providers sit behind an adapter.** No provider comes first: the adapter speaks three common formats, and the user picks from an equal list or gives an address ([D-32](DECISIONS.md)).
- **Tools are identical** for both kinds. The built-in agent uses the same definitions as the MCP server, so neither gets a hidden power.
- **Unattended repair** starts with a deterministic watcher for known failures. For anything else, the user chooses per environment: a built-in agent, an external program, or "only notify me".
- **AI spending** is counted apart from the infrastructure budget. There is no limit of tokens unless the person sets one by month (D-36), only a limit on steps per question. When one is reached, built-in agents stop and say so.
- **What leaves the machine:** a built-in agent sends the goal, redacted model data and tool results to the chosen provider. The app says this before the first use. With no key configured, nothing is sent.

### The AI API key

Principle 5 says to store no credentials. An AI key is different from a cloud session, because there is no existing login to borrow, but the aim is the same: **Infrarium never writes the key to its database, files, logs or exports.** It stores only a reference to where the key is.

| Setup | Where the key lives |
|---|---|
| Desktop | The system's own store: Windows Credential Manager, macOS Keychain, or Secret Service on Linux. The user pastes the key once, or points to an existing environment variable |
| Runner, or Linux without a keyring | Provided by the user through the service manager, for example systemd credentials, or an environment variable |

**API keys only.** A Claude subscription cannot power built-in agents: Anthropic does not permit third-party apps to offer Claude.ai login or use subscription credentials. A subscription still works with the user's own Claude Code or Claude Desktop, connected as an external agent.

In local protected mode, the agent process runs under its own account, separate from both the user and the engine, so the key is supplied as on a runner.

Only the `infrarium agent` process reads the key. The engine and the interface can ask "is a key present?", never "what is it?". It is not passed to `tofu` or any other tool, and never appears in a prompt. Removing it in Infrarium deletes the entry from the system store. If no safe place exists, the app refuses to save the key rather than write it to a file.

The limit: in simple mode, another program running as the same user may be able to read the system store. A dedicated key with a spending limit at the provider is recommended.

| Role | May do | Enforced by |
|---|---|---|
| Architect | Propose designs, draft changes | Tool scope |
| Builder | Submit changes for execution | Tool scope and policy |
| Watcher | Read, raise incidents | Read-only scope |
| Fixer | Submit repairs tied to an incident | Tool scope and policy |
| Auditor | Read all, block a change | May refuse, can never approve |

A role is a set of allowed tools attached to the agent's token, plus a suggested prompt. The Auditor always includes the deterministic checks; an LLM reviewer can add a block with a reason, and a human can lift it.

**As built in Milestone 1b.** The app starts one `infrarium agent ID` process per agent in use and talks to it in JSON lines. The conversation stays in that process's memory, and ends with the app. Before each call to its AI, the process asks the engine for room under the monthly limit, if there is one; 16 calls at most for one question. It knows where the person is looking, and says what it is doing, which the world shows on the element. The person can stop it. An answer names things by their id, which the app turns into numbers shown in the world. The stored key is tied to its address, and no redirection is followed, so it cannot be sent elsewhere. The app's system question comes before anything is sent to a new address. Not built yet: a plan it shows and follows, memory between conversations, resuming after a stop or a crash, cost in money, answers word by word, roles, unattended work, and asking a built-in agent through MCP.

### MCP surface

**As built in Milestone 1b,** 21 tools that change nothing real. To read: `world_overview`, `activity_list`, `world_search`, `thing_get`, `access_explain`, `person_view`, `names_list`. To build what is described: `item_add` (up to 50 at once, linked together), `item_change`, `item_remove`, `change_undo`, `project_move`, `project_remove`, `project_detect`, `project_import`, `project_refresh`, `project_compare`. To work with the person: `world_show`, `work_say`, `human_request`, `human_answers`.

The engine serves them at `http://127.0.0.1:PORT/mcp`, with one key per agent, shown once and kept only as a hash.

**Undoing.** Each change of the description keeps what was there before. It is put back only if nothing changed since; otherwise the engine refuses and says so. A source that comes back is no longer trusted. Built-in agents do not get the two that take a folder. The rest of this list is the plan for Milestones 2 to 5, and the built names replace the older ones.

Targets specification `2026-07-28`, which is **stateless**: no session, no handshake, and state passes through explicit handles. Our change id is such a handle.

- Read: `project_detect`, `project_import`, `project_list`, `scene_get`, `thing_get`, `health_get`, `history_list`, `cost_get`, `rules_get`, `policy_explain`, `revision_compare`
- Work: `design_propose`, `change_create`, `rollback_create`, `destroy_create`, `operation_create` (restart, replace), `change_simulate`, `change_rehearse`, `what_if`, `change_submit`, `change_get`, `change_cancel`, `incident_list`, `incident_update`, `change_block` (Auditor)
- Interface: `focus`, `highlight`, `create_view`, `replay`, `add_panel`
- Requests to a human: `human_request`, for any human-only operation, and `propose_rule`

`change_submit` returns at once with `queued`, `awaiting_approval` or `blocked` and the reason. The agent carries on with unrelated work and calls `change_get` later.

**Approvals never travel through MCP.** The protocol can ask the client for input, but the client is the agent's own program, so an answer proves nothing about a human.

## 6. Keeping the user's project untouched

Importing looks harmless, but standard commands write. Rules for the read-only phase:

| Hazard | Answer |
|---|---|
| `init` writes `.terraform` and can change the lock file | Work on an exported copy in the engine's cache, with `-lockfile=readonly` |
| `plan` writes a lock object in the state bucket | Observation uses `-lock=false`; plans meant to be applied take the lock |
| `git worktree` writes in the user's `.git` | Export files instead during observation |
| **Loading a project can run code**: external data sources and providers execute during `plan` | First import is static parsing only. Running the tool needs a human "I trust this project" |
| Applying OpenTofu on a Terraform state may make it unusable by the original tool | Use the tool the project already uses. Switching is an explicit human choice |
| Local state sits beside the code | Read a copy during observation; operate on the original only for an approved apply |

**Uninstall** removes the engine, its cache and its data. The code, Git history and state backend are standard and stay. Files under `infrarium/` in the repository are inert text and can be deleted.

Generated infrastructure is plain HCL without any Infrarium module or provider.

## 7. Interface

- **Reference:** the approved [prototype](https://claude.ai/artifact/PmD9MDkxwEqmbsz9gGPtRs) (private link) and the rules in `desktop/src/ds/README.md`.
- **Every proposed change is shown in the world, not only described.** Approve, destroy, rollback and simulation play from Now to After, with numbered steps matching the text. The text complements the scene.
- **Two views, one scene graph.** A pure TypeScript function turns the model into positioned zones and blocks. The 2D and 3D renderers draw the same result, so they cannot disagree. Layout is deterministic: the same project always looks the same, and small changes move little.
- **Nesting:** region → VPC → availability zone → subnet → resource. Things without a place (IAM, DNS) sit in a side area.
- **Security groups** appear on demand: selecting a resource, or a toggle, draws who may reach whom.
- **Agents** are small drones, one per active agent, placed beside the resource they work on. Each shows its role, current step and reason in the agent's own words. Idle agents wait in a dock. They are driven by journal events, never by decoration.
- **Themes** are data files: colors, shapes by kind, labels. Shapes and words are the same for every provider.
- **Timeline.** A slider moves through revisions. Comparing two of them shows added, removed and changed blocks in one scene, with the cost difference.
- **Rendering:** instanced meshes, on-demand frames, few draw calls. See the [performance test](PERFORMANCE-TEST.md). Without usable GPU acceleration, the app starts in 2D and says why.
- **Honest display:** every value carries a provenance, and shape and text differ, not only color.

| Provenance | Appearance |
|---|---|
| Live | Solid, with observation time |
| Delayed | Solid, dimmed, clock badge with age |
| Declared (from code, not verified) | Solid outline, "from code" |
| Planned | Transparent ghost |
| Simulated | Dashed, with a permanent "Simulation" frame around the view |
| Estimated | "≈" prefix, assumptions one click away. For the effect of a direct change, a ghost with a dashed outline (proposed) |
| Unknown effect (proposed) | Hatched area over everything the command could reach |

  Traffic particles are only "live" when driven by a real metric. Otherwise they are labeled illustrative.

- **Dropping a resource** (Milestone 3). The person drags a resource into a place, or clicks it to put it where they are. Its place and likely links are named before it is dropped, by simple rules of the engine, without an AI. Then the agent of Infrarium reads what is around and proposes its links one by one, each with a reason, all adjustable. It asks at most one question, about use and never about technique, with the likely answer already marked "Supposed". Something that exists is attached without being changed. Without an agent, the person links it by hand. Nothing real is created before the usual approval.
- **Agent intents.** `focus` and `replay` are suggestions. If the human has moved the camera in the last 10 seconds, or is exploring, a small "Show me" button appears instead. If the human asked the question, the camera moves.
- **Views** are versioned files in `infrarium/views/`, validated against a schema: filters, grouping, panels, camera marks.
- **Custom experiences** have two tiers. Tier 1, declarative views, covers most needs. Tier 2, generated code, runs in a sandboxed frame with an opaque origin, no network, no Node and a narrow message API. It receives redacted data and can *request* a change that then needs a human click.

### Desktop security baseline

Sandbox and context isolation on, Node integration off, strict content security policy, custom `app://` protocol rather than `file://`, IPC sender validation, navigation and new windows denied, permission requests denied, unused fuses off. These are the current Electron checklist items. A test asserts them on the packaged app.

## 8. Simulation

- **Design checks** are data-driven rules over the graph, independent of the emulator. The first ones: load balancer with fewer than two availability zones; database subnet group with fewer than two; private subnet without the route it needs; public database; overlapping address ranges.
- **Cost** is always offered, whatever the provider. Each price comes from the first source available in the table below ([D-07](DECISIONS.md)). The panel shows the monthly total, assumptions, largest items, savings suggestions from fixed rules (for example an unattached disk or an idle NAT gateway), and a traffic slider that recalculates usage-based items.

  | Order | Price source | Shown as | Counts as "within budget" | Milestone |
  |---|---|---|---|---|
  | 1 | Official: the provider's public price list or API, or Infracost if the user has it | "≈", with source and date | Yes | 2, AWS first |
  | 2 | The user's own price, such as "this VPS costs €6 a month" | "≈", "your price", with date | Yes | 2 |
  | 3 | Researched by an AI agent, with link and date | **"AI estimate, not verified"** | **No**, until a human confirms it. It then becomes source 2 | 6 |
  | 4 | None | **"Price unknown"**, and the total is marked incomplete | No, see "Unknown means ask" | 2 |

  Infrarium's own code does every calculation. An AI may find a price, explain costs or suggest savings, but never supplies a total. An AI-researched price without a link is refused. Entering or confirming a price is human-only, so an agent cannot make its own change affordable. Prices keep their currency; mixed currencies are shown as separate totals rather than converted silently.

- **Rehearsal** uses AWS Emulator behind an adapter, optional, labeled "does not prove IAM, security or a real deployment".
- **What-if** changes parameters on a copy of the model. It uses simple stated formulas and shows its assumptions. It is not a load test.

## 9. Health without an agent on servers

EC2 status checks, load balancer target health and CloudWatch through the read-only profile; SSH only for user-declared hosts. All are polled, so data is "delayed" by nature and shows its age. Metric queries can cost money, so polling is budgeted and the frequency is visible.

## 10. Repository layout

```
api/       openapi.yaml, generators, generated TypeScript types
engine/    Go module: cmd/infrarium, internal/{api,model,change,policy,journal,exec,views}, adapters/
desktop/   Electron main and preload, React interface, scene
docs/      this folder
fixtures/  sample IaC projects and recorded plans, no real account data
```

## 11. How the principles are tested

| Principle | Test | Milestone |
|---|---|---|
| No side effects | Hash the project tree and state before and after import; `plan` output unchanged | 1 |
| Idempotent | Submit the same request twice; second changes nothing | 4 |
| Recoverable | Kill engine, then tool, then both, at each step of an apply; restart the service during an apply | 4, 6 |
| Safe concurrency | Two changes at once; an outdated plan; a foreign lock | 4, 6 |
| Rules not bypassable | From the agent's account, attempt the action by API, CLI, MCP, file edits, Git hooks and hostile HCL | 5 |
| No secrets | Seed fixture secrets, then search database, logs, API and MCP output | 1 onward |
| Tamper-evident | Alter an audit row; verification reports it | 4 |
| One manager per resource (proposed) | A direct change on a resource managed by code is refused | 4 |
| Conversion changes nothing real (proposed) | Same readings before and after; a wrong value is caught | 4b |
| Not a point of failure | Stop and uninstall the platform; the deployed app still answers | 7 |

Fault-injection tests run against fixtures and emulators. Nothing touches a real account without explicit approval for that action.
