import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import start from "./start.cjs";

function folder(...versions: string[]) {
  const dir = mkdtempSync(join(tmpdir(), "infrarium-start-"));
  for (const v of versions) {
    mkdirSync(join(dir, v));
    writeFileSync(join(dir, v, "is"), v);
  }
  return dir;
}
const now = (dir: string) => readFileSync(join(dir, "out", "is"), "utf8");

it("takes the new version once it is whole, and leaves nothing behind", () => {
  const dir = folder("out", "next", "parts");
  expect(start.takeNext(dir)).toBe(false); // still being copied
  expect(now(dir)).toBe("out");
  writeFileSync(join(dir, "next.ready"), "");
  expect(start.takeNext(dir)).toBe(true);
  expect(now(dir)).toBe("next");
  expect(readdirSync(dir)).toEqual(["out"]);
});

it("always has a whole version after a stop halfway", () => {
  const dir = folder("old", "next");
  writeFileSync(join(dir, "next.ready"), "");
  expect(start.takeNext(dir)).toBe(true);
  expect(now(dir)).toBe("next");

  const lost = folder("out");
  writeFileSync(join(lost, "next.ready"), ""); // it says ready, but is not there
  expect(start.takeNext(lost)).toBe(false);
  expect(now(lost)).toBe("out");
  expect(existsSync(join(lost, "old"))).toBe(false);
});
