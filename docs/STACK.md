# Stack: verified choices

Checked on **2026-12-26** against package registries, source archives and official documentation. The decided stack holds. Four points need attention and are marked **!**.

License column: "OK" means usable whether Infrarium later chooses a permissive or a copyleft license.

## Engine

| Component | Version | License | Note |
|---|---|---|---|
| Go | 1.27.5 in the dev environment | BSD-3 | OK |
| `modelcontextprotocol/go-sdk` | 1.9.1 | Apache-2.0, some parts still MIT | Supports MCP `2026-07-28` and four older revisions. **!** Apache-2.0 excludes *GPL-2.0-only* |
| `modernc.org/sqlite` | 1.64.0 | BSD style | Pure Go, so no C compiler for three systems |
| `oapi-codegen` | 2.9.0 | Apache-2.0 | Supports OpenAPI 3.1. Build tool |
| `coder/websocket` | 1.8.17 | ISC | OK |
| `hashicorp/hcl/v2` | 2.26.0 | MPL-2.0 | Static import. OK with conditions, below |
| `hashicorp/terraform-json` | 0.29.0 | MPL-2.0 | Reads plan and state JSON. OK with conditions, below |
| `google/jsonschema-go` | 0.4.4 | MIT | Describes the agents' tools. Comes with the MCP SDK, along with `uritemplate` (BSD-3), `segmentio/encoding` (MIT), `golang.org/x/oauth2` and `x/time` (BSD-3) |
| No AI provider library | | | Built-in agents speak three HTTP formats directly, so every provider is treated the same ([D-35](DECISIONS.md)) |
| `golang.org/x/term` | 0.49.0 | BSD-3 | Hides a key typed on the command line |
| `zalando/go-keyring` | 0.2.9 | MIT | System credential store on the three systems. Brings `godbus/dbus` (BSD-2) and `danieljoos/wincred` (MIT). Used for real on Linux only. On Linux it needs a Secret Service such as GNOME Keyring |

MPL-2.0 is copyleft per file: changes to *those files* must be published, our own files are unaffected. It works with permissive and GPL projects.

SSH: use the user's `ssh` program, and `ssh -G <host>` to resolve aliases, rather than a parsing library. It honors the full configuration, but may run `Match exec` commands found there, so it is called only for hosts the user picks.

## Desktop

| Component | Version | License | Note |
|---|---|---|---|
| Electron | 45.8.2 | MIT | Version 45 has Chromium 156 and Node 24. Only the latest three major versions are supported, with a new one about every 8 weeks: **plan regular upgrades** |
| React | 19.3.1 | MIT | |
| Vite / Vitest | 8.4.6 / 5.1.2 | MIT | |
| Three.js | 0.188.0 | MIT | |
| React Three Fiber | 9.8.2 | MIT | Requires React `>=19 <19.4`, so React stays pinned below 19.4 |
| drei | 10.7.9 | MIT | Import only what is needed |
| Base UI (`@base-ui/react`) | 1.10.0 | MIT | For the new interface: menus, lists, dialogs and focus, without looks. Accepted by the owner 2026-12-26 ([D-37](DECISIONS.md)) |
| Lucide (`lucide-react`) | 1.96.0 | ISC | Icons of the new interface, without provider logos. Accepted with it |
| Playwright | 1.66.1 | Apache-2.0 | Tests only |
| TypeScript | 7.1.2 | Apache-2.0 | **!** see below |
| `openapi-typescript` | 7.13.0 | MIT | **!** Declares TypeScript 5 and does not work with 7. We run it in `api/` with its own TypeScript 5.9.3; the app uses 7. The mismatch never reaches the product |

Rejected: **elkjs** for graph layout, offered under EPL-2.0 or GPL-3.0-or-later. That would weigh on the open license question. Our nested-zone layout is simple enough to write.

Packaging tool (electron-builder or Electron Forge): decided in Milestone 7.

## External tools

They are detected on the user's machine and never bundled in v1.

| Tool | Version | License | Note |
|---|---|---|---|
| OpenTofu | 1.13.13 | MPL-2.0 | Tested here: JSON events, detached runs, stale plans |
| Terraform | user's | Not open source | Called if the project already uses it. Never distributed |
| AWS CLI, `ssh`, `git` | user's | | Called as programs |
| Other clouds' command lines (Azure's `az`, Cloudflare's `cf`), Bicep, Ansible | user's | | Not used yet. Ansible accepted 2026-12-28 ([D-53](DECISIONS.md)), on Windows through WSL. Versions and licenses to check before use |

### ! Infracost

The brief assumes Infracost. It has changed:

- The current v2 command line **requires signing in** to an Infracost account (or a token), and contacts Infracost's servers for prices and settings. Its core is Apache-2.0.
- I did not find official documentation of exactly what a scan sends.
- A user report says v2 no longer accepts a usage file, which our traffic slider would rely on. Not verified.
- The older 0.10 line still gets releases (0.10.54, December 2026) and accepts plan JSON, but needs an API key, and users describe it as the old line.

AWS publishes its price files openly: I downloaded the index without credentials. A small built-in estimator for v1's resource types is therefore feasible. The owner decided: **built-in by default, Infracost as an option for people who already use it** ([D-07](DECISIONS.md)).

### ! AWS Emulator

An official AWS product, generally available since 11 November 2026, licensed CC0 with Apache-2.0 vendored code.

- **Native on Linux only.** macOS and Windows need Docker, with an image built locally.
- **Telemetry is on by default.** Our adapter sets `EMULATOR_TELEMETRY=off`.
- Everything is in memory, for one account and one region.
- AWS says Terraform support varies by service, IAM is not evaluated like the real thing, and unimplemented calls return HTTP 501.
- A third-party project reports a 44 % pass rate for EC2 and a known bug on security groups. Both matter to us.
- Code it runs is not isolated from the user's account.

It stays the choice, as an **optional** rehearsal. A 501 is reported as "not covered by the emulator", never as a failure of the user's design. Alternatives behind the same adapter: Floci (MIT) and LocalEmu (Apache-2.0). LocalStack's free community edition ended in March 2026.

## AWS icons

AWS allows customers and partners to use its architecture icons in diagrams, but the page names no license for shipping them inside software. Its trademark guidelines forbid altering logos and restrict third-party references to plain text.

Therefore: neutral shapes drawn by us, and service names as text. The user may point the app to an icon package they downloaded; it is read from their disk, unmodified, and never copied into the repository. Bundling would require written permission from AWS. This is my reading, not legal advice.

## Still to verify

- Software rendering and Wayland behavior on real machines ([performance test](PERFORMANCE-TEST.md)).
- Graceful interruption of `tofu` on Windows.
- Whether the emulator can run a load balancer and database design through OpenTofu.

## Sources

[MCP changes](https://modelcontextprotocol.io/specification/2026-07-28/changelog) ·
[MCP Go SDK](https://github.com/modelcontextprotocol/go-sdk) ·
[OpenTofu S3 backend](https://opentofu.org/docs/language/settings/backends/s3/) ·
[Electron security](https://electronjs.org/docs/latest/tutorial/security) ·
[Electron support policy](https://electronjs.org/docs/latest/tutorial/electron-timelines) ·
[Electron 45](https://www.electronjs.org/blog/electron-45-0) ·
[R3F performance](https://r3f.docs.pmnd.rs/advanced/scaling-performance) ·
[openapi-typescript and TypeScript 7](https://github.com/openapi-ts/openapi-typescript/issues/2841) ·
[Infracost](https://github.com/infracost/infracost) ·
[Infracost network and sign-in](https://www.infracost.io/docs/ai_editor_plugins/windows_enterprise_it_guide/) ·
[Infracost v2 user report](https://github.com/CloudConsultancies/demoOTA/issues/17) ·
[AWS Emulator guide](https://docs.aws.amazon.com/pdfs/emulator/latest/userguide/emulator-ug.pdf) ·
[Emulator with Terraform, third party](https://github.com/sanlega/keepstack) ·
[Emulator comparison](https://innomizetech.com/blog/free-local-aws-emulators-in-2026-what-each-one-runs-and-where-each-one-stops) ·
[AWS price files](https://docs.aws.amazon.com/awsaccountbilling/latest/aboutv2/using-the-aws-price-list-bulk-api.html) ·
[AWS icons](https://aws.amazon.com/architecture/icons) ·
[AWS trademark guidelines](https://aws.amazon.com/trademark-guidelines) ·
[Anthropic rules on credentials in third-party products](https://code.claude.com/docs/en/legal-and-compliance) ·
[Claude Code permissions](https://code.claude.com/docs/en/permissions) and [sandbox](https://code.claude.com/docs/en/sandbox-reference).
Versions and licenses not linked above were read from npm, the Go module proxy and the packages themselves.
