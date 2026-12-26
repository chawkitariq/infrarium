import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { WORDS } from "./words";

const go = (f: string) => readFileSync(new URL(`../../engine/adapters/opentofu/${f}`, import.meta.url), "utf8");

it("knows the French for every word the engine names", () => {
  const said = [...["aws.go", "azure.go"].flatMap((f) => [...go(f).matchAll(/\{"\w+", "([^"]+)", "\w+", \w+, /g)].map((m) => m[1]!)),
    ...[...go("catalog.go").match(/var shown = [\s\S]*?\n}/)![0].matchAll(/": "([^"]+)"/g)].map((m) => m[1]!)];
  expect(said.length).toBeGreaterThan(70);
  expect(said.filter((w) => !WORDS[w])).toEqual([]);
});
