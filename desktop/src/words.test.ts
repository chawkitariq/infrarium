import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { speak, T } from "./text";
import { note, openPorts, word, WORDS } from "./words";

const go = (f: string) => readFileSync(new URL(`../../engine/adapters/opentofu/${f}`, import.meta.url), "utf8");

it("knows the French for every word the engine names", () => {
  const said = [...["aws.go", "azure.go", "cloudflare.go"].flatMap((f) => [...go(f).matchAll(/\{"\w+", "([^"]+)", "\w+", \w+, /g)].map((m) => m[1]!)),
    ...[...go("catalog.go").match(/var shown = [\s\S]*?\n}/)![0].matchAll(/": "([^"]+)"/g)].map((m) => m[1]!)];
  expect(said.length).toBeGreaterThan(70);
  // Values and names of facts that the reading writes itself.
  said.push("Yes", "No", ...[...readFileSync(new URL("../../engine/internal/model/model.go", import.meta.url), "utf8").matchAll(/^\t(?:AlsoOpenTo|OpenToInternet)\s+= "([^"]+)"/gm)].map((m) => m[1]!),
    ...[...go("graph.go").matchAll(/(?:Value|Label): "([^"]+)"/g), ...go("dialect.go").matchAll(/Kind: "code", Name: "([^"]+)"/g)].map((m) => m[1]!));
  expect(said).toContain("Also open to");
  expect(said.filter((w) => !WORDS[w])).toEqual([]);
});

it("says ports and ranges in French", () => {
  speak("fr");
  expect(word("10.0.0.0/16 on port 22")).toBe("10.0.0.0/16 sur le port 22");
  expect(word("its own network on every port")).toBe("son propre réseau sur tous les ports");
  expect(T.accepts("every port")).toBe("Accepte tous les ports depuis");
  speak("en");
  expect(T.accepts("every port")).toBe("Accepts every port from");
});

it("says open ports in one short text", () => {
  expect(openPorts(["22", "every port"])).toBe("Open, every port");
  expect(openPorts(["port not known"])).toBe("Open, port not known");
  expect(openPorts(["80", "443"])).toBe("Open, port 80, 443");
});

it("says in French what an account could not give", () => {
  const read = ["aws", "cloudflare"].map((p) => readFileSync(new URL(`../../engine/adapters/${p}/read.go`, import.meta.url), "utf8")).join("\n");
  const lists = [...read.matchAll(/ctx, r, "([A-Z][^"]+)"|missed\("([^"]+)"/g)].map((m) => (m[1] ?? m[2])!.replace(/ of $/, " of x.fr"));
  const why = [...readFileSync(new URL("../../engine/adapters/program/program.go", import.meta.url), "utf8").matchAll(/Err\w+\s+= errors.New\("([^"]+)"/g)].map((m) => m[1]!);
  expect(lists.length).toBeGreaterThan(35);
  expect(why).toHaveLength(7);
  speak("fr");
  for (const l of lists) for (const w of why) for (const i of ["", " in 3 regions", " in eu-west-3"]) expect(note(`${l}${i} could not be read: ${w}.`)).not.toMatch(/could|the |this | in /);
  expect(note("Servers in eu-west-3 could not be read: this sign-in may not read it.")).toBe("Serveurs à Paris : cet accès n’a pas le droit de le lire.");
  speak("en");
});
