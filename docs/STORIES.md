# Story priorities

Status: **approved** 2026-12-26 (Milestone 0), then updated. Each story reads "As a DevOps engineer, I want to...".

- **Must**: version 1 is not credible without it.
- **Should**: in version 1, but can be reduced if time is short.
- **Later**: after version 1. The design leaves room for it.

| # | Story | Priority | Milestone | Smallest acceptable version |
|---|---|---|---|---|
| **Start and connect** |||||
| 1 | Import my project | Must | 1 | OpenTofu/Terraform project of any provider, static first, plan after "I trust this project" |
| 2 | Use my existing cloud and SSH connections | Must | 1 | List profiles and host aliases; nothing copied |
| 3 | Use it on Windows, macOS and Linux | Must | 1 to 7 | CI on all three from the start; installers in 7 |
| 4 | Connect any agent by MCP, CLI or API | Must | 1b, 4 | Builds the description in 1b, acts in 4. Known programs offered equally, others by the standard; the app says which were tested |
| 5 | Describe an app and budget, get designs | Must | 3 | Agent proposes, engine checks and prices; two designs for Node.js with PostgreSQL |
| **Build** |||||
| 6 | Simulate with cost first | Must | 2 | Common resources of the first provider, largest items, savings hints, traffic slider; official prices or the user's own, otherwise "price unknown". AI-researched prices in 6 |
| 7 | Watch resources appear live | Must | 4 | Ghost turns solid from real tool events |
| 8 | Rehearse in a local emulator | Should | 2 | Optional, with its limits displayed |
| **Explore** |||||
| 9 | Inspect any component | Must | 1 | Role, links and rules in 1; cost in 2; history in 4; health in 6 |
| 10 | Recognize providers at a glance | Should | 1 | Neutral shapes and names, the same words for every provider |
| 11 | Follow traffic | Should | 2 | Possible paths, labeled illustrative; measured flow in 6 |
| 12 | Replay what happened | Should | 4 | Timeline and comparison of two revisions; free replay from events in 7 |
| 12b | See agents at work | Should | 5 | One drone per agent, with step and reason |
| **Run** |||||
| 13 | Repair failures without waking me | Must | 6 | Failed stateless server restarted or replaced within the rules |
| 14 | Manage while my computer is off | Must | 6 | Runner on a user's Linux server |
| 14b | Use agents inside Infrarium with my own AI API key | Must | 1b, 3, 6 | The central way to work. Equal list of AIs and any compatible address, key in the system store in 1b; a plan, memory and resuming in 3; unattended repair in 6 |
| **Control** |||||
| 15 | Choose autonomy per environment | Must | 5 | Three levels, enforced in the engine |
| 16 | Stop agents | Must | 4 | One button, effective immediately for new work |
| 17 | Be asked without everything stalling | Must | 4 | Approval queue; unrelated work continues |
| 18 | Enforce rules | Must | 5 | Small fixed vocabulary, accepted by a human |
| 19 | Roll back | Must | 4 | New change returning to an older commit, with data warning |
| 20 | Destroy safely | Must | 4 | List, database backup first, typed name |
| 21 | Boost agents temporarily | Should | 5 | Scope and expiry |
| **Customize** |||||
| 22 | Ask why my app is slow and be shown | Should | 7 | Agent uses health data, `focus` and `highlight` |
| 23 | Ask for a manager view | Should | 7 | Declarative view with cost and health |
| 24 | Have an agent compose a custom experience | Should | 7 | Declarative tier first, sandboxed code second |
| **Trust** |||||
| 25 | Add and remove with no side effects | Must | 1, 7 | Project hash identical after import; uninstall test |
| 26 | Safe retries and concurrency | Must | 4, 6 | Idempotency key, queue, stale plan refused |
| 27 | Clean crash recovery | Must | 4 | Kill tests at every step |
| 28 | Least privilege | Must | 5 | Protected mode and documented IAM policies |
| 29 | No dependency of my services on the platform | Must | 7 | Services answer after uninstall |
| 30 | Restore after a computer reset | Must | 7 | Rebuild from Git, cloud and export |

| **Always as code** (decided 2026-12-28) |||||
| 31 | Bring in what exists without any code | Must | 3b | Read one cloud, then its code, imports only, and the same readings before and after; what cannot be read is said |
| 32 | See the consequence before validating | Must | 2 | Calculated, estimated and unknown effects look different in the world and in words |
| 33 | Know before approving if I can go back | Must | 2, 4 | The preview says which data would be lost |
| 34 | See a change made elsewhere | Must | 3b | Both values shown; I choose which one stays |
| 35 | Choose the provider's own format | Should | 3b | CloudFormation first |
| 36 | Turn the inside of a server into code | Should | 4 | Ansible playbook, with WSL or the runner; what is not in it is listed |

**Story 32, as lived.** Sara asks for a test server for the shop. A hatched server appears in her cloud with its price, its links and "≈ estimated by Infrarium". She likes it, the agent writes its code, and the shape turns clear: now it is calculated by OpenTofu. She approves, and it turns solid. **It works when** she never needed to know the name of a tool.
