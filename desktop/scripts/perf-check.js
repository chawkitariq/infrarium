// Judges what does not depend on the graphics card.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const dir = process.argv[2];
const { renderer, runs } = JSON.parse(readFileSync(join(dir, readdirSync(dir)[0]), "utf8"));
console.log(renderer);
console.table(runs);
const bad = runs.filter((r) => r.mode.startsWith("instanced") && (r.drawCalls > 300 || r.idleFramesPerSecond > 0));
if (runs.length !== 5 || bad.length) {
  console.error("Too many draw calls, or drawing while idle.");
  process.exit(1);
}
