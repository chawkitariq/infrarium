import { describe, expect, it } from "vitest";
import { Atlas, picture } from "./atlas";
import { arrangeWorld } from "./ds/world/layout";
import { filtered, find, INTERNET, titles, Tree, type World, type WorldThing } from "./nest";

const zero = { places: 0, things: 0, resources: 0, suggested: 0, unreadable: 0 };
const place = (id: string, parent = "", provider = "") => ({ id, parent, name: id.toUpperCase(), kind: "group", provider, origin: "hand", suggested: false, summary: zero }) as World["places"][number];
const thing = (id: string, parent: string, more: Partial<WorldThing> = {}): WorldThing => ({
  id, parent, name: id, address: id, kind: "compute", provider: "", type: "", label: "Server", dataClass: "unknown", lifecycle: "declared", prominence: "block", provenance: "declared", facts: [], origin: "code", suggested: false, source: "s", ...more,
});
const link = (from: string, to: string, kind = "connects") => ({ from, to, kind, provenance: "declared", origin: "hand", suggested: false }) as World["links"][number];
const source = (id: string) => ({ id, name: id, environment: "test", path: "", directory: ".", tool: "opentofu", trusted: false, connections: [], importedAt: "" }) as World["sources"][number];
const world = (places: World["places"], things: WorldThing[], links: World["links"] = []): World => ({ places, things, links, sources: [source("s"), source("s2")], summary: zero, crossing: 0 });


const many = world(
  [place("a"), place("a1", "a"), place("a2", "a1"), place("b", "", "cloudy"), place("b1", "b", "cloudy"), place("c"), place("d"), place("e")],
  [thing("x", "a2"), thing("y", "a"), thing("net", "b1", { prominence: "zone", kind: "zone" }), thing("sub", "net", { prominence: "zone", kind: "zone" }), thing("z", "sub"), thing("rule", "b1", { prominence: "detail", owner: "z", label: "Security rule" }),
    thing("c0", "c"), thing("d0", "d"), thing("e0", "e"), thing("e1", "e"), thing(INTERNET, "", { source: undefined, name: "Internet" })],
  [link("x", "z"), link("a", "z"), link(INTERNET, "z", "allows"), link("y", "x")],
);

describe("the places to go into", () => {
  const a = new Atlas(many);

  it("puts everything where the engine says, and a detail with what it belongs to", () => {
    expect(a.path(a.place("x")).map(a.name)).toEqual(["A", "A1", "A2"]);
    expect([a.place("rule"), a.drawn("rule")]).toEqual(["net", "z"]);
    expect(a.spots.get("a")).toMatchObject({ count: 2, parent: "" });
  });

  it("makes one place of a network, whatever it is divided in", () => {
    expect(a.spots.has("sub")).toBe(false);
    expect([a.place("z"), a.place("sub"), a.drawn("sub")]).toEqual(["net", "net", "net"]);
  });

  it("says it on what is drawn when a rule or a network differs", () => {
    const b = new Atlas(world([place("a")], [thing("net", "a", { prominence: "zone", kind: "zone", lifecycle: "create" }), thing("other", "a", { prominence: "zone", kind: "zone", lifecycle: "update" }), thing("z", "net"), thing("ok", "net"), thing("rule", "net", { prominence: "detail", owner: "z", lifecycle: "update" })]));
    expect([b.why.get("z"), b.why.has("ok")]).toEqual([expect.stringContaining("rule"), false]);
    expect([b.spots.get("net")!.planned, b.spots.get("other")!.planned]).toEqual([true, false]);
    expect(b.spots.get("other")!.alert).toContain("other");
    expect(b.spots.get("a")!.alert).toBeTruthy();
  });

  it("does not stop at places of the code that only lead to one other", () => {
    const code = (id: string, parent = "") => ({ ...place(id, parent), origin: "code" }) as World["places"][number];
    const w = world([code("p"), code("r", "p"), code("s", "r"), code("q"), code("q1", "q"), code("q2", "q"), place("o"), place("o1", "o")], [thing("x", "s"), thing("y", "q1")]);
    const b = new Atlas(w);
    expect([...b.spots.values()].map((s) => s.name).sort()).toEqual(["O", "O1", "P · R · S", "Q", "Q1", "Q2"]);
    expect([b.spot("p")?.id, b.spot("r")?.id, b.path("p")]).toEqual(["s", "s", ["s"]]);
    expect(b.spot("s")!.parent).toBe("");
  });

  it("keeps projects and environments that share a place apart", () => {
    const b = new Atlas(world([place("a")], [thing("x", "a"), thing("y", "a", { source: "s2" }), thing("n", "a", { prominence: "zone", kind: "zone" }), thing("h", "a", { source: undefined, origin: "hand" })]));
    expect([...b.spots.values()].filter((s) => s.parent === "a").map((s) => s.name).sort()).toEqual(["s / test", "s2 / test"]);
    expect([b.where("x"), b.spots.get("n")!.parent, b.place("h")]).toEqual(["A › s / test", "s@a", "a"]);
  });

  it("finds the closest place that holds several things", () => {
    expect([a.common(["x", "y"]), a.common(["x", "z"]), a.common(["x"]), a.common([])]).toEqual(["a", "", "a2", ""]);
  });

  it("names what needs a look, all the way up", () => {
    const b = new Atlas(world([place("a"), place("b", "a")], [thing("x", "b", { lifecycle: "delete" }), thing("y", "b", { lifecycle: "create" })]));
    expect(b.spots.get("a")!.alert).toBe("x: exists, but is not in your code");
    expect(picture(b, "simple").things.map((t) => [t.id, t.tone, t.change])).toEqual([["x", "warn", undefined], ["y", undefined, "add"]]);
  });
});

describe("the picture", () => {
  const a = new Atlas(many);
  it("draws what sends to what, once, and what is open to all only when asked", () => {
    expect(picture(a, "simple").links.map((l) => [l.from, l.to])).toEqual([["x", "z"], ["a", "z"], ["y", "x"]]);
    const access = picture(a, "access");
    expect(access.links).toEqual([{ from: INTERNET, to: "z", tone: "warn" }]);
    expect(access.things.filter((t) => t.tone).map((t) => t.id)).toEqual(["z"]);
    expect(a.spots.get("b")!.open).toBe(1);
  });
  it("gives every thing a spot of its own, in a place that exists", () => {
    const p = picture(a, "simple"), l = arrangeWorld(p.places, p.things, p.links);
    for (const t of p.things) expect(l.things.has(t.id) && (!t.place || l.places.has(t.place)), t.id).toBe(true);
  });
  it("tells things apart that share a name", () => {
    const t = titles([thing("1", "", { name: "shop" }), thing("2", "", { name: "shop", label: "Database" }), thing("3", "", { name: "shop" }), thing("4", "", { name: "other" })]);
    expect([...t.values()]).toEqual(["Server shop", "Database", "Server shop", "other"]);
  });
});

describe("the tree", () => {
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
    const p = picture(new Atlas(big), "simple");
    arrangeWorld(p.places, p.things, p.links);
    find(new Tree(big), "t99", (t) => t.label);
    expect(performance.now() - start).toBeLessThan(1500);
  });
});
