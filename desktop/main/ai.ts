import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { readFile, writeFile } from "node:fs/promises";
import { createInterface } from "node:readline";

export interface Refusal { code: string; message: string }
export interface AgentEvent { type: "tool" | "answer" | "problem" | "done"; tool?: string; text?: string; code?: string; message?: string; tokens?: number; limit?: number; model?: string }

function refused(errors: string): Refusal {
  try {
    return JSON.parse(errors) as Refusal;
  } catch {
    return { code: "agent", message: errors.trim().replace(/^infrarium: /, "") };
  }
}

/** The built-in agents. Each runs in its own process, and a key only passes through on its way to the system's store. */
export class Agents {
  private running = new Map<string, ChildProcessWithoutNullStreams>();
  constructor(private binary: string, private dataDir: string, private send: (agent: string, event: AgentEvent) => void) {}

  private start(...args: string[]) {
    return spawn(this.binary, ["--data-dir", this.dataDir, ...args], { stdio: ["pipe", "pipe", "pipe"], windowsHide: true });
  }

  /** Runs one command, with its secret on standard input, where no other program can read it. */
  private once(args: string[], input = ""): Promise<{ text: string; refusal?: Refusal }> {
    return new Promise((done) => {
      const child = this.start(...args);
      let text = "", errors = "";
      child.stdout.on("data", (d) => (text += d));
      child.stderr.on("data", (d) => (errors = (errors + d).slice(-2000)));
      child.stdin.on("error", () => undefined); // it may end before it has read everything
      child.once("error", (e) => done({ text, refusal: { code: "agent", message: e.message } }));
      child.once("close", (code) => done({ text, refusal: code === 0 ? undefined : refused(errors) }));
      child.stdin.end(input);
    });
  }

  async models(format: string, address: string, key: string): Promise<{ models?: string[]; refusal?: Refusal }> {
    const { text, refusal } = await this.once(["models", format, address, "--json"], key);
    return refusal ? { refusal } : { models: JSON.parse(text) as string[] };
  }

  /** With the key the agent already has. */
  async modelsOf(id: string): Promise<{ models?: string[]; refusal?: Refusal }> {
    const { text, refusal } = await this.once(["models", id, "--json"]);
    return refusal ? { refusal } : { models: JSON.parse(text) as string[] };
  }

  saveKey = async (id: string, key: string) => (await this.once(["save-key", id, "--json"], key)).refusal;
  forgetKey = async (id: string) => (await this.once(["forget-key", id, "--json"])).refusal;

  /** Its process keeps the conversation, and only in memory. */
  ask(id: string, text: string, where: string) {
    let child = this.running.get(id);
    if (!child) {
      const mine = (child = this.start("agent", id));
      this.running.set(id, mine);
      let errors = "";
      mine.stderr.on("data", (d) => (errors = (errors + d).slice(-2000)));
      mine.stdin.on("error", () => undefined);
      mine.once("error", () => undefined); // close follows
      createInterface(mine.stdout).on("line", (line) => this.send(id, JSON.parse(line) as AgentEvent));
      mine.once("close", () => {
        if (this.running.get(id) !== mine) return; // ended by us
        this.running.delete(id);
        this.send(id, { type: "problem", ...refused(errors) });
        this.send(id, { type: "done" });
      });
    }
    child.stdin.write(`${JSON.stringify({ text, where })}\n`);
  }

  stop = (id: string) => void this.running.get(id)?.stdin.write('{"stop":true}\n');

  reset = (id: string) => void this.running.get(id)?.stdin.write('{"reset":true}\n');

  end(id: string) {
    const child = this.running.get(id);
    this.running.delete(id);
    child?.stdin.end();
  }

  /** Settles once they are gone, or after 5 seconds. */
  async endAll() {
    const gone = [...this.running.values()].map((child) => new Promise((done) => { child.once("exit", done); setTimeout(done, 5000).unref(); }));
    for (const id of [...this.running.keys()]) this.end(id);
    await Promise.all(gone);
  }
}

/** The addresses the person agreed to send things to. */
export class Agreed {
  constructor(private file: string) {}
  private async all(): Promise<string[]> {
    try {
      return JSON.parse(await readFile(this.file, "utf8")) as string[];
    } catch {
      return [];
    }
  }
  has = async (address: string) => (await this.all()).includes(address);
  add = async (address: string) => writeFile(this.file, JSON.stringify([...(await this.all()), address]), { mode: 0o600 });
}
