// Writes src/example.json: the made-up company, read by the real engine.
// Run it after changing the fixtures or the engine: npm run example
import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { mixed } from "../e2e/mixed.ts";

const root = join(import.meta.dirname, ".."), data = mkdtempSync(join(tmpdir(), "infrarium-example-"));
const engine = spawn(join(root, "out", "bin", process.platform === "win32" ? "infrarium.exe" : "infrarium"), ["--data-dir", join(data, "engine"), "engine", "--stay-with-parent"], { stdio: ["pipe", "pipe", "inherit"] });
await new Promise((done) => createInterface(engine.stdout).once("line", done));
const folder = await mixed(data);
const { url } = JSON.parse(readFileSync(join(data, "engine", "engine.json"), "utf8"));
const token = readFileSync(join(data, "engine", "human.token"), "utf8");
const get = async (path) => (await fetch(`${url}/v1/${path}`, { headers: { Authorization: `Bearer ${token}` } })).json();
const world = await get("world"), costs = await get("costs");
engine.stdin.end();
// Nothing of this computer goes into the file, and running it twice changes nothing.
for (const s of world.sources) Object.assign(s, { path: s.name, importedAt: "2026-01-01T00:00:00Z" });
delete world.summary.oldestRead;
for (const p of world.places) delete p.summary.oldestRead;
let text = JSON.stringify({ world, costs });
const byHand = [...world.places, ...world.things, ...world.links].filter((x) => x.origin === "hand").sort((a, b) => (a.name ?? a.label).localeCompare(b.name ?? b.label));
byHand.forEach((x, i) => (text = text.replaceAll(x.id, `${x.id.slice(0, 4)}${String(i).padStart(16, "0")}`)));
world.sources.forEach((s, i) => (text = text.replaceAll(s.id, `prj_${String(i).padStart(16, "0")}`)));
if (text.includes(folder) || text.includes(tmpdir())) throw new Error("A path of this computer was left in the example.");
writeFileSync(join(root, "src", "example.json"), `${JSON.stringify(JSON.parse(text), null, 1)}\n`);
