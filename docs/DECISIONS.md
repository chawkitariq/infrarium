# Architecture decisions

`Decided` comes from the brief. `Accepted` was approved with Milestone 0 on 2026-12-26. `Open` needs an explicit answer. `Proposed` is Claude's design, waiting for the owner.

| # | Decision | Status |
|---|---|---|
| D-01 | Go engine, Electron, React Three Fiber, OpenAPI, SQLite | Decided |
| D-02 | One binary: engine, runner, CLI and MCP server | Accepted |
| D-03 | `tofu` runs detached and reports to a file; a plan interrupted by a crash is never reused | Accepted |
| D-04 | The engine works in its own clone; an `applied` reference per environment marks what is deployed; merging into main is offered, not forced | Accepted |
| D-05 | Approvals never go through MCP | Accepted |
| D-06 | Two ways to use agents: external through MCP or CLI, and built-in with the user's AI API key | Decided by the owner, 2026-12-26 |
| D-07 | Prices from official sources, then the user, then AI research labeled unverified, else "unknown"; Infracost optional | Decided by the owner, 2026-12-26 |
| D-08 | AWS Emulator is optional, with telemetry off | Accepted |
| D-09 | Static import first; running the project's code needs a human's trust | Accepted |
| D-10 | Runner reached through SSH, with no new open port | Accepted |
| D-11 | IAM changes follow the "network or security rules" row | Accepted |
| D-12 | Unknown price, type or effect means ask; in Full access, only if data or the ceiling is at stake | Accepted |
| D-13 | Neutral shapes; official icons only from the user's own download | Accepted |
| D-14 | Use the tool (OpenTofu or Terraform) the project already uses | Accepted |
| D-15 | Project license | Open, not blocking until publication |
| D-16 | On a runner or in protected mode, the user places credentials in the engine's own OS account with standard tools; Infrarium stores only names | Accepted |
| D-17 | An imported environment is read-only until a human enables changes, then Automatic with a budget | Accepted |
| D-18 | Protected mode is recommended at setup, simple mode is always labeled advisory; local protected mode is dropped on any system where isolation cannot be proven | Accepted |
| D-19 | No backup method means a human is asked, even in Full access | Accepted |
| D-20 | The engine's own cloud identity can only be changed by a human, even in Full access | Accepted |
| D-21 | The AI API key stays in the operating system's credential store, or is supplied by the service manager on a runner; Infrarium keeps only a reference | Accepted |
| D-22 | Built-in agents get only Infrarium's tools, with no terminal, and have a separate AI spending limit | Accepted |
| D-23 | Every proposed change is played in the 3D world beside its text | Decided by the owner, 2026-12-26 |
| D-24 | Prepare for teams now, build team features later: every action and approval names a person, and permissions are checked per person, even when there is only one | Decided by the owner, 2026-12-26 |
| D-25 | How the desktop first gets its token from a runner | Open, needed by Milestone 6 |
| D-26 | Project files are read in a separate process with time and memory limits, because a folder is not trusted yet when it is read | Accepted |
| D-27 | Trust is given to a project together with its connections, one per provider at most, and ends when what its code runs changes | Accepted |
| D-28 | GitHub Actions runs once at the end of each milestone, not on small changes. Every run needs the owner's yes | Decided by the owner, 2026-12-26 |
| D-29 | A new Milestone 1b: one world, first launch, menu, settings, and agents that build the description (D-40). Acting on what is real comes with Milestone 4 | Decided by the owner, 2026-12-26 |
| D-30 | No provider has a special place. One autonomy rule everywhere: a known effect may be automatic within the limits, an unknown one asks | Decided by the owner, 2026-12-26 |
| D-31 | The whole infrastructure is made of infrastructures inside infrastructures, to any depth, and grows by importing or creating | Decided by the owner, 2026-12-26 |
| D-32 | No AI has a special place. Known agents and models are offered as an equal list, plus any compatible one | Decided by the owner, 2026-12-26 |
| D-33 | Four menu entries: World, Changes, Agents, Settings | Decided by the owner, 2026-12-26 |
| D-35 | Built-in agents speak the three HTTP formats directly, without a provider's library, which would give one provider a path of its own | Chosen by Claude, easy to change |
| D-36 | A built-in agent has **no limit of tokens** unless the person sets one, by month. A limit is in tokens, not a price, because prices per model are not known yet. Infrarium counts either way | Asked by the owner, 2026-12-27 |
| D-37 | The new interface uses Base UI and Lucide. They come in with it, once the owner approved its design | Accepted by the owner, 2026-12-26 |
| D-38 | Agents of the person connect over HTTP by default, on this computer only, with a key of their own. Starting a command stays for programs that cannot | Decided by the owner, 2026-12-27 |
| D-39 | One family of AI at a time for the whole app, the same with a key and over MCP. Infrarium still favours none. It cannot check what a program of the person really uses, and says so | Decided by the owner, 2026-12-27 |
| D-40 | Agents add, change, move and remove what is **described** in Infrarium, without asking first. Each change has its author and can be undone. A person's change cannot be undone by an agent. Creating or changing anything real still needs its milestone and the person's approval | Decided by the owner, 2026-12-27; undo instead of a question was chosen by Claude |
| D-41 | The Agents page shows work only. The AI, keys and connections are in Settings. The agent inside Infrarium and a program of the person are never in one list | Asked by the owner, 2026-12-27; solution chosen by Claude |
| D-42 | **The agent of Infrarium is the central part of the platform. MCP is a secondary option.** Both keep the same tools, rules and approvals. The platform must stay usable without any AI: seeing, drawing and undoing never need one | First sentence and MCP decided by the owner, 2026-12-27; the rest is how Claude reads it |
| D-43 | After Milestone 1b: simulation and cost first, as planned. A more solid agent, with a resource dropped and linked by it, comes next | Order decided by the owner, 2026-12-27. The start of Milestone 2 waits for the approval of 1b |
| D-44 | Claude, Codex, DeepSeek, Gemini and any compatible AI are offered on equal terms to the built-in agent, in alphabetical order. The model that answers is always shown, under the name its provider gives | Asked by the owner, 2026-12-27 |
| D-45 | Back to simplicity. Each screen has a budget of words and controls (`desktop/src/ds/README.md`), measured before it is delivered. Activating the agent is three gestures: AI, key, model. "Add" opens its list at once. MCP and rare settings are folded under Advanced | Asked by the owner, 2026-12-27; solution chosen by Claude |
| D-46 | **Infrastructure is always managed as code.** The native tools read, help write the code, check, and run operations that change no setting. Replaces the choice between code and direct, made the same day | Decided by the owner, 2026-12-28 17:46; the role of the native tools is how Claude reads it |
| D-47 | The truth is the code, never Infrarium's record. What has no code is seen only, and is brought into code before it is changed | Follows from D-46 |
| D-48 | As code means OpenTofu or Terraform, or the provider's own format such as CloudFormation or Bicep. One format per project | Choice asked by the owner, 2026-12-28; "proprietary" read by Claude as the provider's own format |
| D-49 | Withdrawn with direct changes: there is no catalogue of actions and no free command | 2026-12-28 |
| D-50 | An effect is calculated by the tool, estimated by Infrarium, or unknown. The three always look different. An approval for real rests on a calculated effect; an estimate is for choosing | Shown in the prototype the owner validated, 2026-12-28 |
| D-51 | Undoing is returning to an older commit, as a new change. The preview says when data would not come back | Follows from D-46 |
| D-52 | What exists is brought into code only after a proof that nothing real changes, and readings before and after must match. It is the way in, in a milestone 3b | Proposed |
| D-53 | The inside of a server is an Ansible playbook, called as an external program. On Windows it needs WSL. Since D-46 it is needed for the part of milestone 4 that configures servers, not later | Ansible accepted by the owner, 2026-12-28; the date follows from D-46 |
| D-54 | AWS comes first in the order of work and tests, because the owner mostly uses it. The product stays neutral (rule 4): same words, same rules, no special place | Order decided by the owner, 2026-12-28 |
| D-55 | Until something is published, nothing keeps working with an earlier version: no conversion, no old format, no old interface. If the way data is stored changes, the earlier data is set aside, not deleted | Asked by the owner, 2026-12-28; setting it aside is chosen by Claude |
| D-56 | On the owner's computer, the app stays in one folder and opens from one shortcut. A new version is put beside it and takes its place at the next opening. The data is elsewhere, so it stays | Asked by the owner, 2026-12-28; solution chosen by Claude |
| D-57 | The 24 rules in `CLAUDE.md` win over the brief and older documents. Two rules of the brief change: all management goes through Infrarium, which keeps the history; and work stops for approval only before a new milestone of the app | Approved by the owner, 2026-12-28 |
| D-58 | Cloudflare is a cloud like the others, read through its own command `cf` when real accounts are read. Its resources are recognized in code from Milestone 2 | Asked by the owner, 2026-12-28 |
| D-59 | A proposed change is kept apart from the described world, worked out again each time it is opened, and marked outdated when what it needs is gone. New tables are added beside the old ones, so that the owner's data stays (D-55) | Chosen by Claude, 2026-12-28 |
| D-60 | Order of work: read real accounts (3b, part 1), then write their code with its proof (part 2), then create and change for real from an approved preview (part 3), then the complete agent with drag and drop. AWS and Cloudflare first | Owner, 2026-12-28 19:21 |
| D-61 | An account is a place, a sign-in is a key to it. Two keys to one account give one place, recognized by its number, which is checked again before each reading. The key that may do less is used first; a root key is accepted to read, and flagged. An account is stored as a source, like code | Claude, 2026-12-28. The owner did not object |
| D-62 | One world with spaces at the top, such as Personal and Company. A change that touches two spaces that hold accounts is refused | Claude, 2026-12-28, for the owner's two AWS accounts |
| D-63 | An account is read through the provider's own command line, from a fixed list of questions. `--query` keeps the rest, such as the variables of a function, out of Infrarium. Keys in environment variables are not passed on, so they cannot win over the chosen sign-in | Claude, 2026-12-28 |
| D-64 | A reading that misses something that was read before, and in which things are gone, does not replace the older one. The next key is tried, then the older picture stays with a warning. A failure is retried once | Claude, 2026-12-28, after the review |
| D-65 | The code of what exists is written by OpenTofu and corrected by Infrarium until its plan holds imports only, without an AI. What cannot be proven stays seen only, with the reason | Claude, 2026-12-28 |
| D-66 | Keeping this code attaches nothing: the state is made at the first approved change. The code names its account and is refused in another. A code not kept is forgotten when the account is read again or Infrarium closes | Claude, 2026-12-28 |
| D-67 | Code written for what holds data refuses to remove it (`prevent_destroy`), because the AWS provider would otherwise delete a database without a last copy | Claude, 2026-12-28, after the review |

D-46 to D-54 and D-58 are explained in [Always as code](AS-CODE.md).

D-12, D-19 and D-20 are slightly **stricter than the brief's table** in Full access. Approving the documents accepts that.

## D-03 Detached tool runs

**Why.** In my test, killing OpenTofu during an apply made it forget a resource it had just created, and the old plan was then accepted again. **Consequence.** The engine must supervise by file and process identity instead of a pipe, which needs separate work on Windows. **Alternative refused.** Running the tool as an ordinary child process is simpler, but turns an engine crash into orphaned resources.

## D-06 Who runs the AI?

**Decided by the owner on 2026-12-26: both.** External agents use the platform through MCP or CLI, and the platform can also run its own agents with the user's AI API key.

**How it is built.** Built-in agents run in a separate process, never in the engine. They have the same tools and limits as external ones. The engine keeps working without any AI.

**Cost of this choice.** We maintain an agent loop and provider adapters, users pay their provider directly, and one kind of secret now needs a safe place (D-21).

**Order.** Both connect in Milestone 1b and may act from Milestone 4, with an approval each time. Autonomy comes in Milestone 5, unattended repair in Milestone 6.

## D-07 Where do prices come from?

**Decided by the owner on 2026-12-26.** Cost simulation is always offered, using the first source available:

1. Official prices: public price list or API, or Infracost if the user has it.
2. The user's own price.
3. A price researched by an AI agent, labeled "AI estimate, not verified".
4. "Price unknown", with the total marked incomplete.

**Why.** Hiding costs for users without AWS or Infracost would lose a core feature, but an invented number is worse than none. The AI finds prices; Infrarium's code calculates. An unconfirmed AI price never counts as within budget.

**Built-in source for AWS.** AWS's public price files, with no account needed. We maintain the mapping for about 12 resource types: servers, disks, load balancers, NAT gateways, databases, public addresses, storage and data transfer. Infracost covers more but requires signing in, so it is optional.

**Order.** Sources 1, 2 and 4 in Milestone 2; source 3 with the built-in agents in Milestone 6.

## D-11 IAM

The brief's autonomy table does not mention IAM. A role change can grant more than any firewall rule, so it follows the same row: reducing rights is automatic, extending them asks.

## D-28 When GitHub Actions runs

| Moment | What runs |
|---|---|
| Every small change | Nothing. Tests run on Linux in the development environment |
| End of each milestone, before merging into main | Tests on Windows, macOS and Linux |
| Work that behaves differently on each system | An extra run on that system, mostly crash recovery (Milestone 4), protected mode (5) and the runner (6) |
| Milestone 7 and each public release | Tests and the installers for the three systems |

This is a schedule, not a permission: **the owner is asked before every run**. Prefer Windows to macOS for extra runs, because macOS costs more per minute. Reconsider once the repository is public, where GitHub's standard machines are free.

For Milestone 1, the run comes after the owner has tried the Windows copy and any problems found are fixed.

## D-31 Infrastructures inside infrastructures

A **place** has one parent and any number of children, with no fixed list of levels: a company, a site, a room, a host, a cloud, an account, a region. Below the places come the networks and things.

- A level says **where** something is. Environment and project are filters across the tree, not levels.
- Code proposes the place, cloud then region. A person can file a project under another place; that changes the view, never the code.
- Every level gives the same summary of everything below it, and can be seen alone. A link that leaves the level is counted, and its other end is not named.
- Agents may suggest places, things and links. Only a human confirms, moves or forgets them.

## D-32 Any agent, any model

**External agents** use the MCP standard or the CLI. The app lists known programs alphabetically, with nothing chosen in advance, plus "Other".

**Built-in agents** speak three common formats, so a new provider rarely needs new code. Checked in the official documentation on 2026-12-26. The three formats are built and tested with a stand-in; **no provider was tried with a real key**:

| Provider | Format | Source |
|---|---|---|
| Claude | Anthropic Messages | Existing design |
| DeepSeek | Chat Completions, documented with tools | [Models](https://api-docs.deepseek.com/quick_start/pricing/), [tools](https://api-docs.deepseek.com/guides/tool_calls/) |
| Gemini | Chat Completions, which Google calls beta | [Compatibility](https://ai.google.dev/gemini-api/docs/openai) |
| GPT | Responses. From GPT-5.4, Chat Completions refuses tools when reasoning is on | [Migration](https://developers.openai.com/api/docs/guides/migrate-to-responses) |
| Other, also on the user's own computer | Chat Completions at the address the user gives | |

Model names change every few months, so the app asks the provider for its list rather than shipping one. The list says which providers were really tested.

The terms of each were read on 2026-12-26. None forbids a person from using their own key in a program on their own computer. What matters to the person is said beside each choice:

- Claude: a key from the Claude Console, never a subscription.
- DeepSeek: terms under the law of China; its privacy policy must be read before sending company data.
- Gemini: the free service may be read by people and used for improvement; in the European Economic Area, Switzerland and the United Kingdom only the paid service is allowed here.
- GPT: what is sent this way is not used for training unless accepted.
