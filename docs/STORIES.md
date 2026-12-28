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

| **Manage as code or directly** (proposed 2026-12-28; milestones as in D-43) |||||
| 31 | Bring in what exists without any code | Must | 2 | Read one cloud and one server through their own tools, read-only; what cannot be read is said |
| 32 | See the consequence before validating, even without a dry run | Must | 2 | Calculated, estimated and unknown effects look different in the world and in words |
| 33 | Choose as code or direct | Must | 4 | One line in the preview, remembered for the place; code recommended |
| 34 | Change a cloud or server directly | Must | 4 | A small catalogue, plus any other command with my approval each time |
| 35 | Know before approving if I can go back | Must | 4 | Yes, from a backup, or no, for each action |
| 36 | Turn what is direct into code | Must | 4b | OpenTofu first; imports only, and the same readings before and after |
| 37 | Choose the provider's own format | Should | 4b | One provider first |
| 38 | Turn the inside of a server into code | Should | 4b | Ansible playbook, if D-53 is accepted; what is not in it is listed |

**Story 33 to 36, as lived.** Sara asks for a test server for the shop. A ghost appears in her cloud with its price, its links and "≈ estimated by Infrarium". One line says "Direct"; she leaves it. She approves, and the ghost turns solid. Two weeks later the test has become useful. She selects the server and chooses **Turn into code**. Infrarium answers: "1 server and 1 access rule move to your shop project. Nothing real changes. 1 value could not be verified: the start-up script." She approves. The world stays the same; only the manager in the panel does not. **It works when** she never needed to know the name of a tool, and the server did not notice anything.

**Later:** team features (accounts, roles, second approver, shared live view; the groundwork is done now), providers the owner does not use yet, Pulumi, Kubernetes, CI/CD, FinOps with real billing, security posture, plugin marketplace, shared team runners with PostgreSQL, passkey approvals.

## Observations

- Milestone numbers of stories 1 to 30 are those of Milestone 0. Since D-43, what was 3, 4, 5 and 6 is 4, 5, 6 and 7.
- Stories 31 to 38 come from the owner's messages of 2026-12-28. They make Milestone 4 larger, hence the proposed 4b.
- Story 14b was added by the owner on 2026-12-26 and is not in the original brief. It makes Milestone 5 larger. Until then, story 5 needs an external agent.
- Story 5 needs an agent, so it lands in Milestone 4, not 2. Milestone 2 delivers the checks and costs it relies on.
- The minimum controls (approval by a human, typed confirmation for destroy) must exist in **Milestone 3**, when the platform first changes something. Until Milestone 4, every apply asks a human.
- Milestone 6 is the heaviest. If time is short, story 24 is the first to reduce to its declarative tier.
