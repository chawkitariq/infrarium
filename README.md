# Infrarium

*Keep your tools. AI agents run them together, and you see everything in one world.*

Infrarium is becoming a desktop platform where AI agents create and run infrastructure with the tools you already use, such as OpenTofu, the AWS CLI and SSH, while you watch and step in when you want.

> **Status: early.** Today it can only look: it opens an OpenTofu or Terraform project, shows it as a 3D or 2D world, and compares it with what exists. It also shows servers and anything you draw by hand, at any depth, and lets an AI agent explain that world and build its description when you ask, with every change undoable. It creates, changes and destroys nothing. Simulation, costs and changes are not built yet.

![A made-up company shown as one world](docs/images/world-3d.png)

## Try it

You need Go 1.27, Node 24 and, for comparing, OpenTofu or Terraform.

```
cd desktop
npm install
npm start
```

Look at the example, or choose **Add my own infrastructure**, then **OpenTofu or Terraform code**. Choose the folder `fixtures/shop-website`, tick an environment, then **Add 1, read only**. Importing reads files and runs nothing. Comparing runs the project's own code in a private copy, so it asks for your trust first.

The same functions exist on the command line while the app is open:

```
desktop/out/bin/infrarium import fixtures/shop-website production
desktop/out/bin/infrarium scene <project>
desktop/out/bin/infrarium help
```

## Documents

- [Architecture](docs/ARCHITECTURE.md), [data model](docs/DATA-MODEL.md), [threat model](docs/THREAT-MODEL.md)
- [Stack](docs/STACK.md), [decisions](docs/DECISIONS.md), [stories](docs/STORIES.md), [performance test](docs/PERFORMANCE-TEST.md)
- [Progress](docs/PROGRESS.md), [original brief](docs/BRIEF.md)

The project's license has not been chosen yet.
