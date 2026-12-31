# Architecture

One page, no server. `npm run build` puts scripts, styles and the font in `out/app/index.html`; it loads nothing from anywhere. Claude gives the page two things, declared in `src/claude.d.ts`:

- `sample`: ask Claude, with tools. It has no memory and only a few rounds per answer.
- `desktop`: the computer, once the app is installed and the person allowed full access. Access is asked again after each new version.

```mermaid
flowchart LR
  P[Person] -->|writes, presses the button| UI[World and conversation]
  UI --> T[talk.ts] <-->|state, tools, answers| C[Claude]
  T --> R[Rooms: accounts, shop]
  R -->|fixed readings| PC[pc.ts, the one door to the computer]
  R -->|judged by run.ts| PC
  P -->|approves one change| A[change.ts] --> PC
  PC --> X[aws, cf, tofu, gh and other tools]
```

## Who does what

| Files in `src/` | Part |
|---|---|
| `main.tsx`, `Chat.tsx`, `RealView.tsx`, `Rich.tsx`, `words.ts` | The screen, in French and English |
| `talk.ts`, `rooms.ts` | The conversation. The state goes with each message, because Claude forgets. Long work goes on alone and calls Claude back once |
| `real-rules.ts`, `real-tools.ts` | What Claude is told, and the tools it has, for real accounts |
| `real.ts`, `items.ts`, `aws.ts`, `cloudflare.ts` | What was read, in the same words for any provider |
| `pc.ts` | The only file that reaches the computer. It hides keys from what tools print |
| `run.ts` | Decides whether a command chosen by Claude only reads |
| `change.ts`, `remove.ts` | A change, from the proposal to the check after it. The removal commands are fixed |
| `code.ts`, `cost.ts` | Creating and changing with OpenTofu, and the estimated cost |
| `rules.ts`, `tools.ts`, `sim.ts`, `shop/` | The made-up shop, and the method given to Claude (`shop/method/`) |
| `design/` | The components and the 3D world |

## What keeps it safe

These hold in the code, never only in what Claude is told.

1. **Only the button starts a change.** Claude proposes; the change runs once, exactly as shown. A tool of Claude cannot press it.
2. **A command is judged by the app.** One known to only read runs at once. Any other, or any unknown one, shows its exact text and waits, 30 minutes at most. `git` and `ssh` always wait. There is no shell and no pipe.
3. **What prints a key is refused**, even with a yes. Keys are also hidden from every answer. This is a net, not a proof: a key of an unusual shape can pass.
4. **Code is checked before OpenTofu sees it.** What could read or run something on the computer, or destroy data, is refused. Texts that AWS would refuse are listed before the button.
5. **The plan shown is the plan applied.** A second plan then checks that nothing is left to do.
6. **Before a removal, what can be kept is kept.** Afterwards the app looks again before saying that the thing is gone.
7. **A creation that stops halfway** says what exists and what is paid, then offers to finish or undo. Nothing is replayed blindly.
8. **What was read is data.** Names, files of a repository and answers of tools never count as orders.

The history is a file on the person's computer. It is not protected against someone who edits it.

## Simulated, estimated, real

The shop always wears the words "Simulation, made-up figures". Costs are estimated by Claude line by line and added up by the app, with the sign "≈". A reading says how old it is. What is planned is hatched blue, what will be removed is hatched red.

## Tests

| Command | What it checks |
|---|---|
| `npm run check && npm test` | Types and rules, without a computer or an account |
| `npm run build && npm run e2e` | The page in a browser, with a stand-in for Claude and for `gh` |
| `npm run e2e:accounts` | Reading, creating, changing and removing with the true `aws`, `cf` and `tofu`, against simulated accounts |

`CHROMIUM` gives the path of a browser when Playwright has none. `PHONE=1` and `THEME=dark` change the screen; pictures go to `out/shots`.

The last command needs, as paths in the environment: `AWS`, `CF` and `TOFU` (the programs), `MOTO` (the `bin` folder of a Python environment with `moto[server]`) and `RC` (an OpenTofu configuration file, for example one that names a local copy of the AWS provider). It runs in a temporary home folder and reaches no real account. Linux only.
