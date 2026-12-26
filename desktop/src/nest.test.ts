import { describe, expect, it } from "vitest";
import type { Rect } from "./layout";
import { filtered, find, INTERNET, nest, Tree, type World, type WorldThing } from "./nest";

const zero = { places: 0, things: 0, resources: 0, suggested: 0, unreadable: 0 };
const place = (id: string, parent = "", provider = "") => ({ id, parent, name: id.toUpperCase(), kind: "group", provider, origin: "hand", suggested: false, summary: zero }) as World["places"][number];
const thing = (id: string, parent: string, more: Partial<WorldThing> = {}): WorldThing => ({
  id, parent, name: id, address: id, kind: "compute", provider: "", type: "", label: "Server", dataClass: "unknown", lifecycle: "declared", prominence: "block", provenance: "declared", facts: [], origin: "code", suggested: false, source: "s", ...more,
});
const link = (from: string, to: string, kind = "connects") => ({ from, to, kind, provenance: "declared", origin: "hand", suggested: false }) as World["links"][number];
const source = (id: string) => ({ id, name: id, environment: "test", path: "", directory: ".", tool: "opentofu", trusted: false, connections: [], importedAt: "" }) as World["sources"][number];
const world = (places: World["places"], things: WorldThing[], links: World["links"] = []): World => ({ places, things, links, sources: [source("s"), source("s2")], summary: zero, crossing: 0 });

const holds = (a: Rect, b: Rect) => b.x >= a.x - 1e-6 && b.z >= a.z - 1e-6 && b.x + b.w <= a.x + a.w + 1e-6 && b.z + b.d <= a.z + a.d + 1e-6;
const overlap = (a: Rect, b: Rect) => a.x < b.x + b.w - 1e-6 && b.x < a.x + a.w - 1e-6 && a.z < b.z + b.d - 1e-6 && b.z < a.z + a.d - 1e-6;

const many = world(
  [place("a"), place("a1", "a"), place("a2", "a1"), place("b", "", "cloudy"), place("b1", "b", "cloudy"), place("c"), place("d"), place("e")],
  [thing("x", "a2"), thing("y", "a"), thing("net", "b1", { prominence: "zone", kind: "zone" }), thing("sub", "net", { prominence: "zone", kind: "zone" }), thing("z", "sub"), thing("rule", "b1", { prominence: "detail", owner: "z", label: "Security rule" }),
    thing("c0", "c"), thing("d0", "d"), thing("e0", "e"), thing("e1", "e"), thing(INTERNET, "", { source: undefined, name: "Internet" })],
  [link("x", "z"), link("a", "z"), link(INTERNET, "z", "allows"), link("y", "x")],
);

describe("the nested picture", () => {
  it("shows places from afar, and what they hold from near", () => {
    const top = nest(many);
    expect(top.blocks.filter((b) => b.place).map((b) => b.thing.id).sort()).toEqual(["a1", "b1"]);
    expect(top.shows("z")).toBe("b1");
    expect(top.shows("rule")).toBe("b1");
    const near = nest(many, "b1");
    expect(near.shows("z")).toBe("z");
    expect(near.shows("rule")).toBe("z");
    expect(near.shows("x")).toBeUndefined();
  });

  it("goes down as far as it takes, when there is little to see", () => {
    const deep = nest(world([place("a"), place("b", "a"), place("c", "b"), place("d", "c")], [thing("x", "d")]));
    expect(deep.blocks.map((b) => b.thing.id)).toEqual(["x"]);
    expect(new Set(deep.zones.map((z) => z.level)).size).toBe(deep.zones.length);
  });

  it("keeps each thing inside its places, and places apart", () => {
    for (const level of ["", "a", "b", "b1", "net"]) {
      const n = nest(many, level, 100);
      const tree = new Tree(many);
      const plates = new Map(n.zones.map((z) => [z.thing?.id ?? z.id, z]));
      const inside = n.blocks.filter((b) => !b.toward && b.thing.id !== INTERNET);
      for (const b of inside) for (const up of tree.chain(b.thing.id).slice(1)) if (plates.has(up)) expect(holds(plates.get(up)!, b), `${b.thing.id} in ${up}`).toBe(true);
      n.blocks.forEach((a, i) => n.blocks.slice(i + 1).forEach((b) => expect(overlap(a, b), `${a.thing.id} ${b.thing.id}`).toBe(false)));
      const own = n.zones.filter((z) => z.plate === "place");
      own.forEach((a, i) => own.slice(i + 1).forEach((b) => expect(overlap(a, b) && !holds(a, b) && !holds(b, a)).toBe(false)));
    }
  });

  it("ends a link that leaves at the edge, with the name of where it goes", () => {
    const n = nest(many, "a");
    expect(n.blocks.filter((b) => b.toward).map((b) => b.thing.name)).toEqual(["B"]);
    expect(n.blocks.some((b) => b.thing.id === INTERNET)).toBe(false);
    expect(nest(many, "b1").blocks.filter((b) => b.toward).map((b) => b.thing.id)).toEqual(["a"]);
    // A link of the place itself is still there once inside it.
    expect(nest(world([place("a"), place("b")], [thing("x", "a"), thing("y", "b")], [link("a", "y")]), "a").blocks.filter((b) => b.toward).map((b) => b.thing.id)).toEqual(["b"]);
    // At their common level it is one line, however many things it stands for.
    expect(nest(many).paths.filter((p) => p.link.kind === "connects" && p.link.to === "b1").length).toBe(2);
  });

  it("can enter a network", () => {
    const n = nest(many, "net");
    expect(n.shows("z")).toBe("z");
    expect(n.blocks.filter((b) => !b.toward && b.thing.id !== INTERNET).map((b) => b.thing.id)).toEqual(["z"]);
  });

  it("keeps each environment on its own plate", () => {
    const n = nest(world([place("a")], [thing("x", "a"), thing("y", "a", { source: "s2" })]));
    expect(n.zones.filter((z) => z.plate === "source").map((z) => z.label)).toEqual(["s / test", "s2 / test"]);
  });

  it("filters by provider and by environment at every level", () => {
    const f = filtered(many, { provider: "cloudy" });
    expect(f.places.map((p) => p.id)).toEqual(["b", "b1"]);
    expect(f.things.map((t) => t.id)).not.toContain("x");
    expect(filtered(many, { source: "s2" }).places).toEqual([]);
  });

  it("finds at every level, whatever the accents", () => {
    const tree = new Tree(world([place("a"), place("b", "a")], [thing("Clé", "b"), thing("other", "b")]));
    expect(find(tree, "cle", (t) => t.label).map((h) => [h.id, h.where])).toEqual([["Clé", "A › B"]]);
    expect(find(tree, "server b", (t) => t.label)).toHaveLength(2);
    expect(find(tree, "", (t) => t.label)).toEqual([]);
  });

  it("stays quick with thousands of things", () => {
    const things = Array.from({ length: 10_000 }, (_, i) => thing(`t${i}`, `p${i % 400}`));
    const big = world(Array.from({ length: 400 }, (_, i) => place(`p${i}`, i < 20 ? "" : `p${i % 20}`)), things);
    const start = performance.now();
    nest(big);
    find(new Tree(big), "t99", (t) => t.label);
    expect(performance.now() - start).toBeLessThan(1500);
  });
});
