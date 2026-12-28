# As code, or directly

Status: **proposed** 2026-12-28, from two messages of the owner the same day. Nothing here is built.
Decisions: [D-46 to D-54](DECISIONS.md). Milestone numbers are those of [D-43](DECISIONS.md), listed in [PROGRESS](PROGRESS.md).

What the owner asked: manage all their IT in the 3D world with agents that use the native tools (a cloud's own command line, SSH); see the consequence before validating; choose between code and creation on the fly; choose the provider's own format or a third-party one; and turn what was made on the fly into code.

## 1. The idea in one table

Every real resource has exactly **one manager**, always visible in its panel.

| Manager | How it changes | Where the truth is | Undo |
|---|---|---|---|
| **Code** | Edit the code, plan, apply | The code in the user's Git and its state | Return to an older commit |
| **Direct** | One action through the provider's tool or SSH | The provider or the server itself | The opposite action, prepared in advance when there is one |
| **None** (seen only) | Infrarium changes nothing | The provider or the server | Not concerned |

- Infrarium's own record is never the truth. For a direct resource it holds what was last read and what was done, so that a change made elsewhere can be noticed.
- **Never two managers.** The engine refuses a direct change on a resource managed by code and offers to edit the code instead, because the next plan would undo it. Restarting is allowed: it changes no setting.
- Removing Infrarium leaves both kinds running and manageable with the standard tools.

**What Infrarium cannot see.** A stack of a provider is recognized through the provider. A resource managed by OpenTofu code that Infrarium never imported usually carries no sign of it. So the first direct change on a resource that Infrarium did not create asks: "Is this managed by code somewhere?"

## 2. The journey

1. Install, connect an AI model.
2. **Bring in what exists**: import code, or read a cloud or server through its own tool. Reading changes nothing and gives no manager.
3. Ask: "Add a server for the shop." The result appears as a ghost in the world, with its links, its cost and what it affects.
4. One line says how it will be made: **As code** or **Direct**. It is changed there, in one click.
5. Approve. The ghost turns solid from real results.
6. Later, on a place or a resource: **Turn into code**.

**Keeping it light.** The question "as code or direct?" is asked once, at the first real creation, with *as code* recommended, then remembered for that place. The format is asked only when *as code* is chosen, and a provider's own format is offered only for resources of that provider.

| Format | Good for | Limit |
|---|---|---|
| OpenTofu or Terraform (third-party) | Several providers in one language | Needs a state file, kept in the user's backend |
| The provider's own, such as CloudFormation or Bicep | One provider, no extra tool | Covers that provider only |

One format per project. A project already in one format stays in it.

## 3. Reading what exists

An adapter lists and reads through the provider's tool, with the user's existing session, after a human agrees for that connection.

- Only **named read commands** are allowed. "It starts with `get` or `list`" is not enough: some of those return secrets or keys.
- Attributes follow the allow-list of the [data model](DATA-MODEL.md). Resource types without a mapping appear as "other".
- What cannot be read for lack of rights is said, never silently absent.

## 4. Two forms of direct change

The agent never gives a line of text to run on this computer. It asks the engine for one of these.

| | Known action | Free command |
|---|---|---|
| What | An entry of a catalogue, in the same words for every provider: create, start, stop, resize, open or close an access, take a snapshot, delete; on a server, install a package, manage a service, write a file | Any other command of an accepted tool, as a list of arguments; on a server, a script |
| Effect before acting | Computed | **Unknown** |
| Who may allow it | The rules, as for code | **A human, each time, at every level, including Full access** |
| Undo | Stated in the catalogue | None promised |

Each catalogue entry declares: what it reads first, how it changes the model, whether it can interrupt service, whether data is at stake, its opposite, and how success is checked. An entry without these is not accepted. The catalogue starts small and grows; the free command covers the rest, so nothing is blocked, only slower.

Full access asks for a free command because [D-12](DECISIONS.md) asks when data or the ceiling may be at stake, and with an arbitrary command nobody can rule that out.

**On a server**, SSH always hands the command to a shell, so a free command there is a script. The human sees the whole script, and the approval covers that exact text.

## 5. Preview when the tool has no dry run

Checked in the official documentation on 2026-12-28:

| Tool | What it really tells in advance |
|---|---|
| OpenTofu, Terraform | A full plan |
| CloudFormation | A change set. The usual one compares with the last deployment, not with reality; the [drift-aware one](https://docs.aws.amazon.com/AWSCloudFormation/latest/UserGuide/drift-aware-change-sets.html) compares with reality, except for some types and secret values |
| Bicep | [What-if](https://learn.microsoft.com/en-us/azure/azure-resource-manager/bicep/deploy-what-if), with known false differences that Microsoft calls noise |
| AWS CLI, for servers and networks | `--dry-run` [checks permission only](https://docs.aws.amazon.com/sdk-for-kotlin/api/latest/ec2/aws.sdk.kotlin.services.ec2.model/-run-instances-request/dry-run.html). It says nothing about the effect |
| Azure CLI, direct commands | A `--what-if` [announced in private preview](https://techcommunity.microsoft.com/blog/azure-deployments-blog/gaining-confidence-with-az-cli-and-az-powershell-introducing-what-if--export-bic/4472147) for about ten commands. Not something to rely on yet |
| SSH | Nothing |
| Ansible | [Check mode](https://docs.ansible.com/projects/ansible/latest/playbook_guide/playbooks_checkmode.html), silent for the modules that do not support it |

So Infrarium computes the preview itself for known actions: read the resource now, apply the declared effect to a copy of the model, then recompute links, access, cost and design checks. This is the same simulation as for code, fed differently.

### Three kinds of effect, always told apart

| Effect | Where it comes from | In the world | In words |
|---|---|---|---|
| **Calculated** | The tool's own plan | Clear ghost, solid outline | "Planned by OpenTofu" |
| **Estimated** | Infrarium's catalogue and a fresh reading | Ghost with a dashed outline and "≈" | "Estimated by Infrarium" |
| **Unknown** | Nobody | Hatched area over **everything the command could reach**: for a script, the whole server | "Effect unknown" |

- Consequences on other things (who loses access, what may stop) are deduced from the links, so they are **estimated at best**, even beside a calculated plan.
- A total takes the least certain of its parts. Color is never the only difference.
- A successful permission check is shown as "right checked" and never raises the certainty.
- An effect counts as *known* for the rules only if the action is in the catalogue and everything it needed was read. One missing value makes it unknown, and the engine asks.

## 6. Recording

Direct changes follow the [same path](ARCHITECTURE.md#3-the-life-of-a-change) as code: draft, plan, simulate, decide, approve, apply, verify, record. What differs:

| Step | For a direct change |
|---|---|
| Plan | The ordered actions, the values read before, the opposite of each |
| Approval binds to | The exact actions, the values read, the rules, the cost |
| Right before acting | Read again. If anything the plan relied on changed, the plan is outdated |
| Journal | The intention is written before the command starts, then its result |
| Verify | Read again and compare with what was announced. A difference is shown as such |
| Revision | The actions, values before and after, who asked, who approved. No commit |

The record can be exported as a readable list of commands, with secrets left out.

**Two limits to state.** A provider has no lock for direct changes, so someone else can act between the last reading and the command. And there is no state file, so what was missed is found only at the next reading.

**After a crash**, nothing is replayed. Before a creation the engine writes down the name it chose and, where the provider accepts one, a unique request token. It then looks for that name in reality. A script on a server that was interrupted has an unknown result, and a human decides.

## 7. Undoing

The preview says which case applies **before** approval, for each action:

| Case | Example | What happens |
|---|---|---|
| **Can be undone** | Resize, open or close an access | The opposite action, with the values read before |
| **Can be undone from a backup** | Overwrite a file, change a database setting | The backup is reported complete before acting |
| **Cannot be undone** | Delete data, a script, a restart | Said plainly, and a human decides if data is at stake |

- An undo is a new change: previewed on today's reality, approved and recorded. It is refused if the resource changed since, and says what changed.
- Undoing a creation is a deletion, with the same care for data.
- An earlier value that is secret is not stored, so that setting cannot be undone, and this is said.
- A file replaced on a server is copied **on that server**, with its rights. Its content never reaches Infrarium.
- **Not locking oneself out.** For a change of firewall, network or SSH on a server, the return to the previous setting is scheduled on the server first, and cancelled once Infrarium has reconnected. To be proven in tests before it is offered.

## 8. Turning direct into code

Works on one resource, a selection or a place. What stays outside is referred to, not copied.

1. **Read** the resources (reading A).
2. **Write** the code on a branch. Secrets become named variables without a value.
3. **Prove**, as in the table below.
4. **Show**: "4 resources change manager. Nothing real changes." with what is proven and what is not. A human approves.
5. **Attach** the resources to the code.
6. **Read again** (reading B). A and B must be equal, apart from values that move by themselves, which are listed.

| Target | Proof before | What attaching does | What the tool does not prove |
|---|---|---|---|
| OpenTofu, Terraform | A plan with `import` blocks showing imports only: nothing added, changed, replaced or destroyed | Writes the state, nothing else | Values marked secret or write-only. Generated code is a [starting point, still experimental](https://opentofu.org/docs/language/import/generating-configuration/) |
| CloudFormation | Infrarium compares the template with reading A, then a change set with imports only | Puts them in a stack. The provider [refuses any other change](https://docs.aws.amazon.com/AWSCloudFormation/latest/UserGuide/import-resources-manually.html) in that operation, but **does not check that the template matches reality** | Hence drift detection right after, before any other change. `DeletionPolicy: Retain` on everything |
| Bicep | What-if with no creation, change or deletion | Nothing: there is no state. The file becomes the reference | False differences are listed one by one, never hidden. The [export](https://learn.microsoft.com/en-us/azure/azure-resource-manager/bicep/migrate) does not cover all types |

**If the proof fails**, the code is corrected and tried again. If it still fails, the resource stays direct, nothing has changed, and the reason is given. A property that cannot be proven stays marked "not verified", and the first change that touches it asks a human.

**Going back.** Detach the resource without deleting it: out of the state, out of the stack with `Retain`, or delete the file.

"Nothing real changes" means settings, data and service. Reading leaves entries in the provider's logs, and importing writes in the state or the stack.

## 9. A server managed by SSH

A server is three things, and only two can become code.

| Part | Becomes |
|---|---|
| **The machine**, when a provider with an API rents it | A resource, as in section 8 |
| **The machine**, when it is physical or has no API | One line in an inventory. It cannot be created by code |
| **What is installed and configured** | An **Ansible** playbook, proposed. Standard, readable, usable without Infrarium |
| **The data** | Never code. A backup |

**How the playbook is made.** From the known actions Infrarium did there and what it reads now: packages, services and the files it manages. It is never presented as complete. The rest is listed under "Not in the code", including what came from free scripts.

**Proof.** Check mode must announce no change. Tasks whose module does not support it say nothing, so they are listed as not verified and are **not** counted as proven. Check mode connects to the server and places temporary files there, which is said.

**Why not the others.** A first-boot script (cloud-init) prepares a new server but does not describe one that already runs; it suits servers that are replaced rather than repaired, and stays an option for those. A saved shell script cannot be compared with reality. A format of our own would break the rule on standard formats.

**Cost of this choice.** Ansible is a new tool in the stack, called as an external program. It [does not run on Windows without WSL](https://docs.ansible.com/projects/ansible/latest/installation_guide/intro_installation.html), so on Windows the proof needs WSL or the runner. Servers also need Python. **The owner decides.** Without Ansible, a server stays direct: managed, recorded, undone where possible, but not convertible inside.

## 10. What each milestone would carry

Proposed. The order of D-43 is kept.

| Milestone | Added by this design | Touches the real |
|---|---|---|
| 2 Simulate, with cost | Read an existing cloud or server through its own tool. The three kinds of effect, for code and for the first known actions | Reads only |
| 3 A solid agent | The agent proposes *as code* or *direct*, and explains why | No |
| 4 Act with approval | Both managers, a first catalogue, undo. Every action approved by a human | Yes, each time |
| 4b Turn into code (new) | OpenTofu first, then a provider's own format, then the inside of servers | Attaches only |
| 5 and after | The rules may allow known actions alone. Free commands never | Within the rules |

## 11. Tests that would prove it

- A direct change on a resource managed by code is refused.
- Every catalogue entry: preview, act, read, undo, read, compared with the first reading, on an emulator or a test server in a container.
- An unlisted command cannot pass as a reading, and a free command cannot be allowed without a human, at any level.
- A missing value turns an estimated effect into unknown.
- Killed before, during and after a creation: never two resources.
- A conversion with one deliberately wrong value is caught, for each format.
- Same readings before and after each conversion.
- The three kinds of effect remain distinct without color.

## 12. For the owner to decide

1. **Ansible for the inside of servers**: yes (recommended), or leave servers direct.
2. **Which provider and which servers first.** All have the same rights in the design, but each needs its own reading, catalogue and format. The order should follow what the owner really uses.
