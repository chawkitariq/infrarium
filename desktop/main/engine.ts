import { spawn } from "node:child_process";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { createInterface } from "node:readline";

export const ORIGIN = "app://infrarium";

export interface Engine { url: string; token: string; /** Settles once its program is gone, or does not want to go. */ stop(): Promise<void> }

/** Starts the engine, or uses the one already running for this data folder. */
export async function startEngine(binary: string, dataDir: string): Promise<Engine> {
  // The engine stops when this pipe closes, even if the app crashes.
  const child = spawn(binary, ["--data-dir", dataDir, "engine", "--stay-with-parent"], { stdio: ["pipe", "pipe", "pipe"], windowsHide: true });
  let errors = "";
  child.stderr.on("data", (d) => (errors = (errors + d).slice(-2000)));
  const line = await new Promise<string | undefined>((done, fail) => {
    child.once("error", fail);
    child.once("exit", () => done(undefined));
    createInterface(child.stdout).once("line", done);
  });
  if (!line && !errors.includes("already running")) throw new Error(errors.trim() || "The engine did not start.");
  const { url } = JSON.parse(line ?? (await readFile(join(dataDir, "engine.json"), "utf8"))) as { url: string };
  const token = await readFile(join(dataDir, "human.token"), "utf8");
  const stop = () => new Promise<void>((done) => {
    if (child.exitCode !== null || child.signalCode !== null) return done();
    child.once("exit", () => done());
    setTimeout(done, 5000);
    child.stdin.end();
  });
  return { url, token, stop };
}

/** Follows the engine's events, and catches up after a lost connection. */
export function follow(engine: Engine, send: (event: unknown) => void) {
  let after = 0, stopped = false;
  const connect = () => {
    // Node's WebSocket accepts headers, which the web's does not.
    const socket = new WebSocket(`${engine.url.replace("http", "ws")}/v1/events?after=${after}`, {
      headers: { Authorization: `Bearer ${engine.token}` },
    } as unknown as string[]);
    socket.onmessage = (m) => {
      const event = JSON.parse(String(m.data)) as { seq: number };
      after = event.seq;
      send(event);
    };
    socket.onclose = () => void (stopped || setTimeout(connect, 1000));
    socket.onerror = () => undefined; // close follows
  };
  connect();
  return () => (stopped = true);
}
