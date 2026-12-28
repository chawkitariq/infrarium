# Threat model

Status: **approved** 2026-12-26 (Milestone 0), then updated. To be revisited at every milestone that adds an entry point.

## 1. What we protect

| Asset | Worst case |
|---|---|
| Cloud and server privileges | Attacker or runaway agent controls the account |
| User data in databases and disks | Permanent loss |
| Human authority (levels, approvals, rules) | An agent approves its own request |
| State and plans | Secrets leak |
| AI API key | Someone else spends on the user's account |
| Audit log and journal | Actions become deniable, recovery goes wrong |
| Money | Uncontrolled spending |

## 2. Who might cause harm

1. **An honest agent making mistakes.** The most likely case.
2. **An agent manipulated** by text it reads: a log line, a tag, a README, a web page.
3. **A malicious project or module** the user imports.
4. **A web page** open in the user's browser that targets the local API.
5. **Another program** running as the same OS user.
6. **A stolen laptop or a compromised runner.**

Out of scope: a hostile OS administrator, a compromised cloud provider, physical attacks on a running machine.

## 3. Trust boundaries

```
[untrusted text] → agent → | MCP, CLI | → ENGINE → | process | → tofu + providers → | cloud API |
[web pages] ──────────────→ | loopback |                 ↑ runs code from the project
generated views → | sandboxed frame | → UI → | API | → ENGINE
```

## 4. Threats and answers

### A. Human authority

| # | Threat | Answer | What remains |
|---|---|---|---|
| A1 | Agent uses its terminal to call `aws` or `tofu` directly | Protected mode: the privileged profile belongs to another OS account or the runner | **Simple mode: not prevented.** The UI says "advisory" permanently |
| A2 | Agent imitates the human to approve or raise its level | Separate human and agent tokens; human-only operations missing from MCP; protected mode requires a passphrase the engine verifies | Simple mode: an agent with a terminal can read the human token. A keylogger under the same account also defeats a passphrase. A runner with approvals from another device is the strongest option |
| A3 | Agent answers an approval sent through MCP | Approvals never use MCP | |
| A4 | Approval reused for different content | Approval bound to a fingerprint, single use, expires | |
| A5 | Agent edits the rules file | Engine enforces the accepted hash only | |
| A6 | Approval fatigue or a misleading summary | The engine, not the agent, writes the approval text. Destructive parts come first. The agent's reason is shown separately, labeled as the agent's words | Human attention |
| A7 | Agent splits a forbidden change into harmless pieces | Rules and budget are evaluated on the **resulting** graph and total, not only the difference | Rules nobody wrote |

### B. Code that runs during planning

This is the least obvious risk, and the hardest part of protected mode. Infrastructure code is a program: the `external` data source and any provider execute during `plan`, and provisioners during `apply`. In protected mode, an agent that can write code could make the *engine* run its commands with privileged credentials.

| # | Threat | Answer |
|---|---|---|
| B1 | Hostile project imported | Static parsing until a human trusts the project |
| B2 | Agent adds an `external` data source, provisioner, or unknown provider | Protected mode checks the code before `init`. Only allow-listed providers with locked checksums. `external`, provisioners and unpinned remote modules need human acceptance |
| B3 | Plan-time code uses write rights | `plan` runs as a **separate low-privilege process** that can see only the exported code and the *plan* credentials. A different profile name in the same account would not be isolation |
| B7 | Ordinary functions such as `file()` read the engine's own files | The isolated process cannot see them; paths outside the export are refused |
| B8 | Code names another profile, role, endpoint or state backend | These settings are controlled by the engine. Changing them is human-only, and a hard-coded profile is reported at import |
| B9 | An allowed provider has data sources with effects, such as invoking a function | Data sources are allow-listed too, not just providers |
| B10 | **Git runs commands**: hooks, filters or merge drivers in a repository the agent can write | The engine uses its own clone with fixed configuration, with hooks and filters off, and treats the agent's commits as untrusted input |
| B4 | Secrets inherited through the environment | Tools start with a minimal, explicit environment |
| B5 | Code changed between check and use | Checks and execution use the same exported commit |
| B6 | Data exfiltrated by a permitted provider | Allow-list limits it. Network restriction on the runner is a later improvement |

The check in B2 is a filter on a complex language, so it must **fail closed**: anything the parser does not understand is refused in protected mode. Every row above becomes a hostile test case in Milestone 5. The isolation method differs by system and is unproven, above all on Windows: **if it cannot be made solid there, local protected mode will not be offered on that system, and the runner will be the answer.** Simple mode has none of these protections.

### C. Local interface

| # | Threat | Answer |
|---|---|---|
| C1 | Web page calls the local API, including by DNS rebinding | Loopback only, token on every request, strict `Host` and `Origin` checks, no permissive CORS, WebSocket authenticated before any data |
| C2 | Script injection through a resource name or log line | Text rendered as text, strict content security policy, no HTML from data |
| C3 | Compromised interface reaches the system | Electron sandbox, context isolation, tiny IPC surface with sender validation |
| C4 | Generated view steals data or acts | Opaque-origin sandboxed frame, no network, redacted data, actions need a human click |
| C5 | Token read by another program | Owner-only file, rotated. Same limit as A2 |
| C6 | A web page or another computer calls the MCP address | It listens on this computer only, checks `Host` and `Origin`, and needs the agent's key |
| C7 | An agent's key leaks from the settings file of a program, where that program keeps it in clear text | One key per agent, with that agent's rights only, never those of a human. Infrarium keeps a hash. Making a new key stops the old one at once, and so does removing the agent. The activity shows its first call since Infrarium opened, every change and every refusal, but not each reading |

### D. Data and secrets

| # | Threat | Answer |
|---|---|---|
| D1 | Secrets reach prompts, logs or the database | Allow-list of attributes, redaction in one place before any output, seeded-secret tests |
| D2 | Secrets in tool error messages | Only error titles written by the tool itself are shown. Titles from providers and all details can quote values, so they are not repeated or stored: the user is told to run a plan to see them |
| D3 | State readable in the bucket | Detect missing encryption, versioning or public access, then recommend. OpenTofu state encryption is supported if configured. **Losing its key makes state unrecoverable**, so we never enable it silently |
| D5 | AI API key leaks | Kept in the system's credential store, read only by the agent process, excluded from logs, prompts, exports and child processes. Seeded-key test. Same-user programs remain a limit in simple mode; use a dedicated, capped key |
| D7 | A manipulated page or setting sends the AI key elsewhere | The key is stored with its address and refused for any other; the address of an agent cannot change; https unless on this computer; no redirections; the system asks before the first use of an address, and of each environment variable that holds a key. The address check does not apply to a variable, since the person sets it outside Infrarium |
| D6 | Infrastructure details reach an AI provider | Redaction first, the system's own question before the first use of an address, provider chosen by the user. External agents send data under their own settings, which we do not control |
| D4 | Stolen laptop | No cloud keys stored by us; full-disk encryption recommended |

### E. Manipulated agents

Text from the infrastructure (tags, logs, names, SSH output) is wrapped and labeled as data in MCP results. That reduces risk but does not remove it. **The real protection is that a manipulated agent still meets the same policy engine.**

**An agent that builds the description (Milestone 1b).** A hostile name or tag may push an agent to add, rename or remove what is described. Nothing real changes, each change has its author, and all can be undone. The person's own changes cannot be undone by an agent. An agent limited to some places cannot touch the others. What remains: a wrong description can mislead a person or another agent. What was read from code and what was only described are therefore always shown apart, and in later milestones a decision on something real never rests on a described fact alone.

**The agent of Infrarium is central (D-42).** The whole platform now leans on an AI provider, with three consequences. Availability: the engine, the rules, stopping and undoing never need the AI. Cost: no limit inside unless the person sets one, in tokens by month, which counts what the provider reports, and one at the provider, which is the only certain one. Privacy: more of the infrastructure goes to that provider, so the address is confirmed by the person once, and a model on their own computer stays possible.

**A program of the person that has a terminal** can act on a provider outside Infrarium. Infrarium cannot prevent it while the credentials are on the same account; it can only notice the difference afterwards by comparing with reality. Prevention needs the credentials to be held where that program cannot reach them: protected mode or a runner. The agent of Infrarium has no terminal, so it is not concerned.

Built-in agents have no terminal, no file access outside the change they are drafting, and no web access in v1. That removes the direct bypass of A1 for them, even in simple mode. They can still write infrastructure code, so part B applies fully.

**Reading a server by SSH (Milestone 1b).** Only a human can start it, after the app's system question. The host is a name from the SSH configuration, never typed text. The command is fixed and only reads. Passwords, unknown host keys, forwarding and local commands are refused. The answer is limited in size, read as data, and what `ssh` itself printed is never shown or stored. A `ProxyCommand` in the person's own configuration still runs, as it does in their terminal.

### F. Integrity and availability

| # | Threat | Answer |
|---|---|---|
| F1 | Two writers | Queue, backend lock, fingerprint check |
| F2 | Crash creates orphans or duplicates | Journal and reconcile; see [Architecture, section 3](ARCHITECTURE.md#crash-recovery) |
| F3 | Repair loop: Fixer replaces a server forever | Limit per resource and period, then open an incident and ask |
| F8 | Agent loop consumes the AI budget | Step limit per question, stop button, count shown, and a monthly limit if the person sets one (none by default, D-36). A limit at the provider is the only certain one |
| F4 | Spending through many small additions | Budget on the environment total; unknown price means ask |
| F9 | Agent invents or misreads a price to fit the budget | Source, link and date required; labeled unverified; never within budget until a human confirms |
| F5 | Audit altered | Hash chain anchored in Git, when pushed |
| F6 | Runner compromised | Role limited to the environment, no inbound port beyond SSH, approvals for destructive actions still need the passphrase. Deny rules on the cloud side are recommended as an independent limit |
| F7 | Malicious dependency or tool | Lock files, checksum verification, minimal dependencies, signed releases (Milestone 7) |

### G. Managing directly (proposed 2026-12-28, not built)

From [As code, or directly](CODE-OR-DIRECT.md). Part A applies in full: in simple mode, a program with a terminal can still go around Infrarium.

| # | Threat | Answer | What remains |
|---|---|---|---|
| G1 | A command does more than its preview says | Known actions have a declared effect, checked by reading afterwards. Free commands are shown as unknown and always need a human | A person who approves without reading |
| G2 | A "read" command returns secrets or changes something | Reading uses a closed list of commands, never a name prefix | An error in the list; each entry is tested |
| G3 | An argument redirects the tool: another address, profile, role, plugin, or a local file read or sent | The engine sets connection and address itself, and refuses these options and file references unless the catalogue allows them | |
| G4 | The user's tool configuration runs programs. [AWS CLI aliases](https://docs.aws.amazon.com/cli/v1/userguide/cli-usage-alias.html) can; so can a `ProxyCommand` in SSH | The engine gives cloud tools a clean configuration without aliases or extensions, holding only the session. Not proven yet for each tool | SSH keeps the user's configuration, as today |
| G5 | Free commands reach other machines through a management service, or change rights | Always a human. The preview names the reach, and says when it cannot be bounded | |
| G6 | A server answers with text meant to manipulate the agent | Treated as data, limited in size; the same rules apply to a manipulated agent | |
| G7 | A change of firewall or SSH locks the person out | Return scheduled on the server before the change, cancelled after reconnecting | Physical or provider console access may still be needed |
| G8 | Someone else changes the resource between the last reading and the command | Read right before acting; compare after | A short window that cannot be closed, since there is no lock |
| G9 | Two managers fight: code undoes a direct change | One manager per resource, checked by the engine; a question on the first change | Code that Infrarium was never shown |
| G10 | A conversion hides a wrong value, applied at the next change | Proof before, readings compared, unproven properties marked, a human for the first change that touches them | Properties a tool never returns |
| G11 | Generated code contains a secret | Secret and write-only values become empty variables; a scan before the commit | Secrets in ordinary fields, such as start-up scripts: those fields are left out and listed |
| G12 | Many approvals of free commands tire the person | The catalogue grows with what is really used, and one approval covers a whole ordered change | Human attention |

## 5. Least privilege on AWS

The project will document three IAM policies, generated for the services in use:

| Role | Rights |
|---|---|
| **observe** | Read-only, no secrets, no bucket contents. Given to agents at most |
| **plan** | observe, plus reading the state object, writing only the lock object, and reading what refresh needs |
| **operate** | Changes, for `apply` only |

State often contains secrets, so code running with *plan* can see them. That is why planning is isolated. A permissions boundary on the operate role is recommended so that it cannot raise its own rights. The user creates these; the platform does not.

## 6. Development safety

- No real cloud credentials in any development or CI environment.
- `.claude/settings.json` denies or asks before cloud and destructive commands. These rules match command text and **can be bypassed**, for example by a wrapper script. They are a reminder, not a barrier.
- On macOS, Linux and WSL2, turning on Claude Code's sandbox in your user settings also hides `~/.aws` and `~/.ssh` from shell commands.

## 7. Accepted limits to state in the product

1. Simple mode is advisory.
2. A rehearsal proves neither IAM nor security.
3. A deterministic check catches known mistakes, not every mistake.
4. Rollback does not bring back deleted data.
5. Protected mode on a single computer is weaker than a runner.
6. The effect of a direct change is an estimate, and that of a free command is unknown (proposed).
7. Some direct changes cannot be undone; the preview says which (proposed).
