# Infrarium

*See your infrastructure in one 3D world, and let Claude do the work.*

Infrarium is a Claude App: one page that installs like a program from Claude. On the left, your cloud accounts as a world you can walk through. On the right, a conversation. You say what you want, Claude shows what would change and what it would cost, and nothing changes before you press the button.

![The made-up shop: a move to another region, shown before it is agreed](docs/images/world.png)

## What it does

- **Shows what you have.** AWS and Cloudflare accounts, read with the sign-ins already on your computer.
- **Creates and changes** AWS resources through OpenTofu code that stays in a folder of yours.
- **Removes** what you no longer want on AWS, after keeping what can be kept.
- **Uses the tools of your computer**, such as `gh`, `aws` or `docker`. Reading runs at once; anything else shows the exact command and waits for you.
- **Studies a GitHub repository** and draws the infrastructure that would suit it.
- **Lets you try without risk** on a made-up shop, where everything is simulated.

It is young, and used by its author only. What is tested, what is not and what is missing: [docs/STATUS.md](docs/STATUS.md).

## Build it

You need Node 22.18 or later.

```
npm install
npm run build
```

`out/app/index.html` is the whole app in one file. Ask Claude to put it in an artifact, open the artifact, then choose **Install the app**. The accounts can only be read once it is installed and has access to your computer. Opened as a plain file, the page shows its screens but Claude does not answer.

An app made by someone outside your organization is generally refused full access to your computer, so build your own.

On the computer: the `aws` and `cf` commands for the accounts, OpenTofu to create and change, `gh` for GitHub. The app says what is missing and offers to install it.

## Where things are kept

| What | Where |
|---|---|
| Your keys and sign-ins | In your tools, as before. The app keeps none |
| The code of an AWS account, its state and its versions | `Infrarium/code/` in your home folder. The state may hold values of AWS in clear |
| Copies made before a removal, and the history | `Infrarium/` in your home folder |
| The conversation and the last readings | In the app |

The names of what is read go to Claude, as anything you write to it. Without the app, everything keeps running, and the code still works with OpenTofu.

## Documents

- [Architecture](docs/ARCHITECTURE.md): how it is made, and what keeps it safe
- [Status](docs/STATUS.md): what works, what was never tried, what comes next
- [Design system](src/design/README.md)

No license has been chosen yet. The earlier desktop program and its engine are in the Git history, before 31 December 2026.
