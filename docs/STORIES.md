# Story priorities

Status: **approved** 2026-12-26 (Milestone 0). Each story reads "As a DevOps engineer, I want to...".

- **Must**: version 1 is not credible without it.
- **Should**: in version 1, but can be reduced if time is short.
- **Later**: after version 1. The design leaves room for it.

| # | Story | Priority | Milestone | Smallest acceptable version |
|---|---|---|---|---|
| **Start and connect** |||||
| 1 | Import my project | Must | 1 | AWS project in OpenTofu/Terraform, static first, plan after "I trust this project" |
| 2 | Use my existing AWS CLI and SSH | Must | 1 | List profiles and host aliases; nothing copied |
| 3 | Use it on Windows, macOS and Linux | Must | 1 to 6 | CI on all three from the start; installers in 6 |
| 4 | Connect any agent by MCP, CLI or API | Must | 4 | Read-only in 1b. Known programs offered equally, others by the standard; the app says which were tested |
| 5 | Describe an app and budget, get designs | Must | 4 | Agent proposes, engine checks and prices; two designs for Node.js with PostgreSQL |
| **Build** |||||
| 6 | Simulate with cost first | Must | 2 | Common AWS resources, largest items, savings hints, traffic slider; official prices or the user's own, otherwise "price unknown". AI-researched prices in 5 |
| 7 | Watch resources appear live | Must | 3 | Ghost turns solid from real tool events |
| 8 | Rehearse in a local emulator | Should | 2 | Optional, with its limits displayed |
| **Explore** |||||
| 9 | Inspect any component | Must | 1 | Role, links and rules in 1; cost in 2; history in 3; health in 5 |
| 10 | Recognize providers at a glance | Should | 1 | AWS and generic themes, neutral shapes, names |
| 11 | Follow traffic | Should | 2 | Possible paths, labeled illustrative; measured flow in 5 |
| 12 | Replay what happened | Should | 3 | Timeline and comparison of two revisions; free replay from events in 6 |
| 12b | See agents at work | Should | 4 | One drone per agent, with step and reason |
| **Run** |||||
| 13 | Repair failures without waking me | Must | 5 | Failed stateless server restarted or replaced within the rules |
| 14 | Manage while my computer is off | Must | 5 | Runner on a user's Linux server |
| 14b | Use agents inside Infrarium with my own AI API key | Must | 5 | Read-only in 1b. Equal list of providers and any compatible address; one conversation panel and unattended repair; key in the system store; AI spending limit |
| **Control** |||||
| 15 | Choose autonomy per environment | Must | 4 | Three levels, enforced in the engine |
| 16 | Stop agents | Must | 4 | One button, effective immediately for new work |
| 17 | Be asked without everything stalling | Must | 4 | Approval queue; unrelated work continues |
| 18 | Enforce rules | Must | 4 | Small fixed vocabulary, accepted by a human |
| 19 | Roll back | Must | 3 | New change returning to an older commit, with data warning |
| 20 | Destroy safely | Must | 3 | List, database backup first, typed name |
| 21 | Boost agents temporarily | Should | 4 | Scope and expiry |
| **Customize** |||||
| 22 | Ask why my app is slow and be shown | Should | 6 | Agent uses health data, `focus` and `highlight` |
| 23 | Ask for a manager view | Should | 6 | Declarative view with cost and health |
| 24 | Have an agent compose a custom experience | Should | 6 | Declarative tier first, sandboxed code second |
| **Trust** |||||
| 25 | Add and remove with no side effects | Must | 1, 6 | Project hash identical after import; uninstall test |
| 26 | Safe retries and concurrency | Must | 3, 5 | Idempotency key, queue, stale plan refused |
| 27 | Clean crash recovery | Must | 3 | Kill tests at every step |
| 28 | Least privilege | Must | 4 | Protected mode and documented IAM policies |
| 29 | No dependency of my services on the platform | Must | 6 | Services answer after uninstall |
| 30 | Restore after a computer reset | Must | 6 | Rebuild from Git, cloud and export |

**Later:** team features (accounts, roles, second approver, shared live view; the groundwork is done now), Azure, GCP, Oracle, full VPS and on-premise management, Pulumi, CloudFormation, Ansible, Kubernetes, CI/CD, FinOps with real billing, security posture, plugin marketplace, shared team runners with PostgreSQL, passkey approvals.

## Observations

- Story 14b was added by the owner on 2026-12-26 and is not in the original brief. It makes Milestone 5 larger. Until then, story 5 needs an external agent.
- Story 5 needs an agent, so it lands in Milestone 4, not 2. Milestone 2 delivers the checks and costs it relies on.
- The minimum controls (approval by a human, typed confirmation for destroy) must exist in **Milestone 3**, when the platform first changes something. Until Milestone 4, every apply asks a human.
- Milestone 6 is the heaviest. If time is short, story 24 is the first to reduce to its declarative tier.
