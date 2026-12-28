# Always as code

Status: **decided by the owner** 2026-12-28 17:46. How to do it is proposed. Built so far: reading OpenTofu and Terraform code, comparing it, and the preview.
Decisions: [D-46 to D-63](DECISIONS.md).

An earlier version of this page let a person choose between code and changes made directly. The owner withdrew that choice: **infrastructure is always managed as code.**

## 1. The rule

| | |
|---|---|
| **Where the truth is** | The code, in the user's Git. Infrarium keeps the history, never the only copy |
| **How anything changes** | The agent edits the code, the tool plans, the human sees and approves, the tool applies |
| **How to undo** | Return to an older commit, as a new change |
| **What has no code yet** | Seen only. Bringing it into code comes before changing it |

Removing Infrarium leaves the code, usable with its own tool.

### What the native tools still do

The cloud command lines (`aws`, `az`, `cf`) and SSH:

1. **read** what exists,
2. help the agent **write the code** of it,
3. **check** the result after a change,
4. run an operation that **changes no setting**, such as a restart. It is approved and recorded like a change.

A command that would change a setting is refused, and the agent offers the code instead.

## 2. The formats

The person chooses, once for each project. A project already in one format stays in it.

| Format | Good for | Limit |
|---|---|---|
| OpenTofu or Terraform (third party) | Several providers in one language. **Recommended** | Needs a state file, kept in the user's backend |
| The provider's own: CloudFormation, Bicep | One provider, no extra tool | Covers that provider only |
| Ansible | The inside of servers | See section 5 |

Cloudflare's own format, `cloudflare.config.ts`, covers Workers only for now, so OpenTofu is the format for Cloudflare.

## 3. Bringing in what exists

This is the way in, not an option for later.

1. **Read** the resources (reading A), with named read commands only. "It starts with `get` or `list`" is not enough: some return secrets. What cannot be read for lack of rights is said.
2. **Write** the code on a branch. Secrets become named variables without a value.
3. **Prove** that nothing real would change, as below.
4. **Show**: "4 resources are now in the code. Nothing real changes." with what is proven and what is not. A human approves.
5. **Attach** the resources to the code.
6. **Read again** (reading B). A and B must be equal, apart from values that move by themselves, which are listed.

| Target | Proof before | What the tool does not prove |
|---|---|---|
| OpenTofu, Terraform | A plan with `import` blocks showing imports only | Values marked secret or write-only. Generated code is a [starting point, still experimental](https://opentofu.org/docs/language/import/generating-configuration/) |
| CloudFormation | Infrarium compares the template with reading A, then a change set with imports only | The provider [refuses any other change](https://docs.aws.amazon.com/AWSCloudFormation/latest/UserGuide/import-resources-manually.html) there but does not check that the template matches reality. So drift detection follows at once, with `DeletionPolicy: Retain` on everything |
| Bicep | [What-if](https://learn.microsoft.com/en-us/azure/azure-resource-manager/bicep/deploy-what-if) with no change | Known false differences, listed one by one, never hidden |
| Ansible | Check mode announces no change | Tasks whose module does not support it say nothing: listed as not verified |

**If the proof fails**, the code is corrected and tried again. If it still fails, the resource stays seen only, nothing has changed, and the reason is given.

## 4. A change made elsewhere

Someone uses the provider's console, or a script. At the next comparison the resource is marked "different from the code", with both values. The human chooses: put back what the code says, or write the new value in the code.

## 5. The inside of a server

| Part | Becomes |
|---|---|
| The machine, when a provider with an API rents it | A resource, as in section 3 |
| The machine, when it is physical or has no API | One line in an inventory |
| What is installed and configured | An **Ansible** playbook. What it does not cover is listed under "Not in the code" |
| The data | Never code. A backup |

**Consequence of the owner's rule.** Ansible is needed as soon as Infrarium configures the inside of a server, which is milestone 4, not later. It [does not run on Windows without WSL](https://docs.ansible.com/projects/ansible/latest/installation_guide/intro_installation.html), so **WSL is needed on the owner's computer before that part of milestone 4**. The rest of milestone 4 (clouds) does not need it. Until then servers can be read and seen, not configured, and Infrarium says so.

**Not locking oneself out.** For a change of firewall, network or SSH on a server, the return to the previous setting is scheduled on the server first, and cancelled once Infrarium has reconnected. To be proven in tests before it is offered.

## 6. How sure a preview is

| Effect | Where it comes from | In the world |
|---|---|---|
| **Calculated** | The tool's own plan of the code | Clear shape, solid outline |
| **Estimated** | Infrarium, from what it knows of the resource type | Hatched shape, dashed outline, "≈" |
| **Unknown** | Nobody | Hatched area over everything it could reach |

Before a real approval, the plan of the code is always there, so what changes is **calculated**. An estimate is still needed in three places, and always says so:

1. **A proposal whose code is not written yet**, or cannot be planned (project not trusted, no connection). It is for choosing, never for approving.
2. **Consequences on other things**: who loses access, what may stop. No tool says it; it is read from the links.
3. **Cost**: public prices for a whole month, without the traffic that nobody knows yet.

A total takes the least certain of its parts. Check mode of Ansible, or a permission check such as `aws ... --dry-run`, never counts as calculated for what it did not say.

## 7. Cloudflare

Asked by the owner on 2026-12-28. Same rules and same place as every other cloud.

| | |
|---|---|
| **Built** | Domains, names, Workers, Pages, R2, D1, KV, queues, tunnels and load balancers are recognized in OpenTofu code. A proxied name is drawn as a way from the internet, through the domain, to what answers, even in another cloud |
| **Built, tested with a stand-in** | Reading an account with [`cf`](https://developers.cloudflare.com/cf/) 1.4.0: zones, A, AAAA and CNAME names, Workers and their domains, Pages, R2, D1, KV, queues, tunnels. Other names are left out, because a TXT may hold a token |
| **Not built** | Prices, load balancers, routes from a zone to a Worker (`cf` has no command that lists them) |
| **What `cf` offers** | Open beta since 2026-09-28. The whole API, JSON output, `--dry-run` that prints the request without sending it and so says nothing of the effect. Apache 2.0 or MIT. Needs Node.js 22 |
| **To respect** | Without `--force` and without a person at the keyboard, a refused deletion ends with "Aborted." and **success** as its exit code. So success is only what a new reading confirms |
| **Sign-ins** | `cf auth login`, or `cf auth create NAME` for more. `cf auth list` gives their names without the network, and `--profile NAME` chooses one |
| **To check** | Windows, a real account, and a sign-in that may only read |

### As built for AWS (3b, part 2)

- OpenTofu itself writes the first version from what it reads. Infrarium then corrects it and plans again until the plan holds imports only. No AI takes part.
- What cannot reach that point stays seen only, with one of six reasons. A value that the cloud does not tell, that moves by itself (the size of a group) or that holds a secret at any depth is not written: `ignore_changes` keeps it as it is, and it is listed.
- Servers that a group makes are left out: the group replaces them.
- Code of what holds data (databases, buckets, disks, files) has `prevent_destroy`, so a later plan that would remove it is refused until a human takes that line out.
- Reading the account again forgets a code not kept, because its proof is of before.
- The code names its account (`allowed_account_ids`), so it is refused in another one.
- A human keeps the code, in a new or empty folder, with a first Git commit. **Attaching (step 5) and reading again (step 6) wait for the first approved change, in part 3.** Until then `imports.tf` holds the import blocks and nothing real, not even a state, exists.
- Cloudflare is not written yet: `cf` gives its sign-in to no other program, so OpenTofu would need an API token.

## 8. What each milestone carries

| Milestone | From this page | Touches the real |
|---|---|---|
| 2 Preview with cost | Estimated proposals, and the calculated effect of code | No |
| 3 A solid agent | The agent writes and edits the code, on a branch, and has it planned | No |
| 3b Bring in what exists | Part 1, built: read AWS and Cloudflare. Part 2, built for AWS: write the code and prove it. Part 3: attach at the first approved change | Reads, then attaches |
| 4 Act with approval | Apply, verify, undo. Ansible for the inside of servers | Yes, each time |
| 5 and after | The rules may allow known changes alone | Within the rules |

Reading a real account, every attach and every apply still need the owner's yes.

## 9. Tests that would prove it

- A command that changes a setting is refused, and offers the code.
- An unlisted command cannot pass as a reading.
- Bringing in with one deliberately wrong value is caught, for each format.
- Same readings before and after.
- A change made elsewhere is found and never overwritten without a human.
- The three kinds of effect remain distinct without color.
