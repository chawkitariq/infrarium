# Data model

Status: **approved** 2026-12-26 (Milestone 0), then updated.

## 1. Principles

- The user's Git repository, state backend and cloud are the truth. For a resource managed directly, the provider or server itself is ([proposed](CODE-OR-DIRECT.md)). The database is an index plus the platform's own records.
- Three generic nouns: **things**, **links**, **events**. Provider words appear only as data, never as tables or core types.
- Every displayed value carries its **provenance** and time.
- Attributes are stored by **allow-list**. Anything else is dropped before it reaches the database.

## 2. Core nouns

### Thing

| Field | Meaning |
|---|---|
| `id` | Stable identifier, derived from environment and source address. `moved` blocks add an alias, so history survives a rename. |
| `environment_id`, `parent_id` | Where it lives, and its containing zone |
| `kind` | Small generic vocabulary: `zone`, `compute`, `database`, `storage`, `network`, `gateway`, `balancer`, `policy`, `identity`, `person`, `agent`, `other` |
| `provider`, `type`, `name`, `address` | For example `aws`, `aws_instance`, `web`, `module.app.aws_instance.web[0]` |
| `data_class` | `stateless`, `stateful` or `unknown`. Unknown is handled as stateful. |
| `lifecycle` | `planned`, `creating`, `present`, `changing`, `deleting`, `gone`, `unknown` |
| `facts` | Allow-listed attributes, each `{value, provenance, observed_at, source}` |

A pipeline stage, a cost item or a Kubernetes workload can be added later as new kinds, without changing the schema.

### Link

`from`, `to`, `kind`, `facts`. Kinds: `contains`, `depends_on`, `routes_to`, `allows`, `attached_to`, `backs_up`, `acts_on`.
`allows` carries direction, protocol and ports; policy uses it to answer "can the internet reach this?".

### Event

Append-only: `seq`, `time`, `environment_id`, `subject`, `type`, `actor`, `change_id`, `payload`. Events feed the live scene, the timeline and replay. A client reconnects with its last `seq`. If that is too old, it reloads a snapshot.

### Provenance

`live` · `delayed` · `declared` · `planned` · `simulated` · `estimated`. When values are combined, the least certain wins. The API has no way to return a value without one.

## 3. Platform records

Every event, decision and approval names a **person**, and an agent's action also names the person it acts for. Permission checks take a person and an operation, never just "is this the app?".

```
project 1─* environment 1─* change 1─* plan
                │              ├─* decision ── approval
                │              ├─* operation 1─* step
                │              └─0..1 revision
                ├─* thing *─* link
                ├─* event
                ├─* incident
                └─1 autonomy, budget, accepted rule-set
```

| Record | Key fields |
|---|---|
| **project** | Repository path, detected tool and version, trusted by (human, time) |
| **environment** | Name, directory, workspace and var files, **connection names** by provider (read, and write if any), region, governing engine, mode |
| **autonomy** | Level, budget, hard ceiling, boost level, scope and expiry, set by (human) |
| **change** | Type (code, or operation with resource addresses), goal in words, requester, agent, base commit, head commit, idempotency key, status |
| **plan** | Digest, tool version, state lineage and serial, redacted summary, cost estimate, expires at |
| **decision** | Result, matched rows of the autonomy table, matched rules, explanation |
| **approval** | Human, fingerprint approved, proof type (click, passphrase, typed name), time, expiry |
| **backup** | Resource, method, reference, completed at, verified |
| **operation** | Tool, argument list, pid, process start time, boot id, event file, lock id, status |
| **step** | Resource address, action, started, completed, resulting id |
| **revision** | Immutable. See below |
| **incident** | Subject, evidence, status, linked changes |
| **price** | Resource or type, amount, currency, unit, source (official, user, AI, unknown), link, date, confirmed by (human) |
| **person** | Name, permissions. One person, the owner, until team features exist |
| **client** | The person it acts for, token hash, human or agent, external or built-in, role, last seen |
| **ai_provider** | Provider, model, key *reference*, monthly limit, spending counted so far |
| **agent_run** | Client, goal, provider and model, steps, tokens, estimated AI cost, linked changes, result |

### Revision

Git commit, plan digest and redacted summary, requester, agent, approval, backup references, result, estimated cost, start and end, previous revision, and a **state snapshot reference**.

The snapshot reference is the backend's own version id, for example an S3 object version, with lineage and serial. The state is *not* copied, since it contains secrets. If the bucket has no versioning, the engine says so and recommends enabling it. It does not enable it by itself.

A rollback is a **new** change whose code returns to an older commit. History is never rewritten, and old state is never pushed back.

## 4. What is never stored

- Cloud keys, SSH keys, passphrases or AI API keys. Only profile names, host aliases and, for an AI key, a reference to its place in the system store.
- Raw state, raw plan JSON, variable values, user data scripts, tool environment variables.
- Attributes marked sensitive by the tool or provider, or not on the allow-list.

The saved plan needed for an apply may contain secrets. It lives in a private directory with owner-only access, uses OpenTofu plan encryption where the project has it configured, and is deleted when the operation closes.

The local API token and the passphrase *verifier* are the platform's own, not cloud credentials. They sit in owner-only files.

## 5. SQLite use

WAL mode, foreign keys on, one writer goroutine, `synchronous=FULL` for the journal. Until something is published there is one schema and no migration: a database of another schema is set aside under another name and Infrarium starts empty (D-55). Migrations start with the first public version.

Queries stay in one package behind an interface so PostgreSQL can be added for team runners. No other abstraction is built for it now.

**Retention:** journal, audit and revisions are kept. Metrics and observation events are thinned after 30 days (configurable).

## 6. Audit log

Each entry contains the hash of the previous one. A chain alone does not stop someone who can rewrite the whole file, so the latest hash is also committed to a separate Git branch, `infrarium/audit`, after each revision, after each blocked action, and at least daily while active. It cannot go in the change's own commit, which exists before approval.

The engine pushes that branch when a remote exists and the user allowed it at setup. Once pushed, altering earlier entries becomes detectable. Without a push, the UI warns that the log is only locally verifiable. Entries newer than the last push remain weaker, and the UI states the last anchored point.

## 7. After a computer reset

| Rebuilt from | What |
|---|---|
| Git | Code, revisions' commits, rules text, views |
| State backend and cloud | Current things and links |
| Export file (`infrarium backup`) | Journal, audit, approvals, revision details |
| **Must be set again by a human** | Autonomy, budgets, acceptance of rules, trust in the project |

The last row is deliberate: a restored machine starts **read-only** and does not inherit authority from a file.

## As built

The current scene of a project is stored as one JSON document, not as rows of things and links. It is always read and replaced whole, and can be rebuilt from the files. Rows arrive with revisions in Milestone 4, when history needs them. Projects, people and events are tables from the start, and every event names a person.

| Record | What it holds |
|---|---|
| **Place** | `id`, `parent`, `kind`, `name`, `provider`, `origin` (`code` or `hand`), `suggested`. One parent, any depth |
| **Source** | An imported project: its place, its connections, and its last problem. An unreadable source keeps its last good scene, marked as old |
| **Connection** | A provider and a name, such as an AWS profile or an Azure subscription. Never a key |
| **Item** | A place, thing or link declared by hand, or suggested by an agent until a human confirms it |

The common world is computed from these on each request and not stored. A thing is identified by its source and its address, so two projects may use the same names. Places read from code get an identifier derived from their position, and moving a project updates what refers to them.

Each provider is described by a **dialect** in `engine/adapters/opentofu`: names, networks, and who can reach what, in common words. AWS and Azure exist. Other providers show their resources as "other", placed under their cloud.

| Record | What it holds |
|---|---|
| **Agent** | Its name, program, the places it may see, who added it, its last call. Its access key changes at every engine start and lives in a private file, not in the database |
| **AI** of a built-in agent | Format, address, model, monthly limit, and **where** its key is: `system`, `env:NAME` or `none`. Never the key |
| **Usage** | Tokens used in the current month, per agent |
| **Request** | A question from an agent, what it is about, and the person's answer |

Events name the agent that acted. Conversations with a built-in agent are not stored.

## Proposed for managing directly (2026-12-28, not built)

From [As code, or directly](CODE-OR-DIRECT.md). Nothing existing is removed.

| Record | Added |
|---|---|
| **thing** | `manager`: `code`, `direct` or `none`. `managed_by`: the project, when it is code. `last_read` |
| **change** | Third type, `direct`, and `conversion` |
| **action** | The catalogue entry, or `free`; tool; argument list with secrets removed; connection name; order in the change |
| **reading** | Resource, allow-listed values, time, a digest of what the plan relied on, and what could not be read |
| **effect** | What changes, and its `certainty`: `calculated`, `estimated` or `unknown`, with its source |
| **undo** | `yes`, `from_backup` or `no`; the opposite action; the backup reference |
| **conversion** | Resources, target format, commit, proof, readings A and B, properties not verified, resources left out and why |
| **revision** | For a direct change: actions and readings instead of a commit and a plan digest. The same timeline holds both |

- `certainty` is about an effect and `provenance` about a value. A calculated effect gives `planned` values, an estimated one `estimated`. An unknown effect gives no value at all.
- A free command that contains a secret is refused, not stored: secrets are passed by name. Detection is best effort, so the human sees the text before it is recorded.
- An earlier secret value is recorded as "not kept", which makes that setting impossible to undo.
- The catalogue is part of the program, not user data. A version of it is recorded with each action.
- After a computer reset, direct resources are found again by reading. Their history comes from the export file, since Git does not hold it.
