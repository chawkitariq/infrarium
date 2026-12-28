import { expect, it } from "vitest";
import { Atlas, picture } from "./atlas";
import type { Schemas } from "./client";
import { Bill, difference, full, short } from "./costs";
import example from "./example.json";
import type { World } from "./nest";
import { Simulation, type Preview } from "./simulation";
import { speak } from "./text";

const world = example.world as unknown as World, costs = example.costs as unknown as Schemas["Costs"];
const shop = "prj_0000000000000000:", web = `${shop}aws_instance.web[0]`, db = `${shop}aws_db_instance.main`, sg = world.things.find((t) => t.owner === db && t.id !== db)?.id;
const some = (id: string) => world.things.find((t) => t.id === id)!;

/** The shop with a third server, without its first one, and with a setting of the database changed. */
const preview = (certainty: "calculated" | "estimated"): Preview => ({
  change: { id: "chg_1", title: "x", at: "2026-01-01T00:00:00Z", state: "ready" },
  effects: [{ id: "chg_1:1", does: "create", certainty }, ...(sg ? [{ id: sg, does: "update" as const, certainty }] : []), { id: web, does: "delete", certainty }],
  hits: [{ id: db, what: "loses", about: web }], opens: [], accessUnclear: false, lost: [], dataUnclear: false, costs: [], costUnknown: 0, findings: [],
  world: { ...world, things: [...world.things.map((t) => (t.id === web ? { ...t, lifecycle: "delete" as const } : t)), { ...some(web), id: "chg_1:1", name: "Third", lifecycle: "create" as const, was: undefined }],
    links: [...world.links.map((l) => (l.from === web || l.to === web ? { ...l, change: "cut" as const } : l)), { from: "chg_1:1", to: db, kind: "connects", provenance: "estimated", origin: "hand", change: "added" } as World["links"][number]] },
});

it("shows now without any trace of the change, and after with all of it", () => {
  const now = new Simulation(preview("estimated"), false), after = new Simulation(preview("estimated"), true);
  const before = picture(now.atlas, "simple", undefined, now), then = picture(after.atlas, "simple", undefined, after);
  expect(before.things.map((t) => t.id)).not.toContain("chg_1:1");
  expect(before.things.filter((t) => t.change ?? t.tone)).toEqual([]);
  expect(before.links.filter((l) => l.tone)).toEqual([]);
  expect(before.things.map((t) => t.id).sort()).toEqual(picture(new Atlas(world), "simple").things.map((t) => t.id).sort());
  const of = (id: string) => then.things.find((t) => t.id === id)!;
  expect(of("chg_1:1")).toMatchObject({ change: "add", sure: "estimated" });
  expect(of(web)).toMatchObject({ change: "remove" });
  expect(of(db)).toMatchObject({ change: "edit", tone: "warn" });
  expect(then.links.some((l) => l.tone === "cut" && (l.from === web || l.to === web))).toBe(true);
  expect(then.links.find((l) => l.from === "chg_1:1" && l.to === db)?.tone).toBe("agent");
  expect(now.steps).toEqual(after.steps); // the numbers do not move between the two
});

it("draws what the tool worked out as certain", () => {
  const sim = new Simulation(preview("calculated"), true);
  expect(sim.sure).toBe("calculated");
  expect(picture(sim.atlas, "simple", undefined, sim).links.find((l) => l.from === "chg_1:1" && l.to === db)?.tone).toBe("plan");
});

it("adds up costs by place, and always says what is not known", () => {
  const atlas = new Atlas(world), bill = new Bill(costs, atlas), all = bill.in("");
  expect(all.known.get("USD")).toBeCloseTo(costs.totals.find((t) => t.currency === "USD")!.monthly, 0);
  expect(all.unknown).toBe(costs.unknown);
  expect(short(bill.of(web)!)).toBe("≈ $17");
  expect(full(all)).toMatch(/^≈ \$\d+ a month, price unknown for \d+$/);
  expect(full({ known: new Map([["USD", 10], ["EUR", 5]]), unknown: 0 })).toBe("≈ $10 + €5 a month");
  expect(short({ known: new Map(), unknown: 2 })).toBe("price unknown");
  expect(full({ known: new Map([["USD", 0]]), unknown: 0 })).toBe("No cost of its own");
});

it("says what a change adds to the bill", () => {
  expect(difference({ costs: [{ currency: "USD", monthly: 20, before: 2.77 }], costUnknown: 1 })).toBe("≈ +$17 a month, price unknown for 1");
  expect(difference({ costs: [{ currency: "USD", monthly: 20, before: 20 }], costUnknown: 0 })).toBe("Unchanged");
  expect(difference({ costs: [], costUnknown: 1 })).toBe("Price unknown");
  speak("fr");
  expect(difference({ costs: [{ currency: "EUR", monthly: 5, before: 9.5 }], costUnknown: 0 }).replace(/\s/g, " ")).toBe("≈ -4,50 € par mois");
  speak("en");
});

it("shows a link where it leads, and a step for it", () => {
  const p = preview("estimated"), l = p.world.links.find((x) => x.change === "added")!, id = l.id ?? "chg_1:9";
  l.id = id;
  p.effects.push({ id, does: "create", certainty: "estimated" });
  const sim = new Simulation(p, true);
  expect(sim.steps.some((e) => e.id === id)).toBe(true);
  expect(sim.at(id)).toBe(l.to);
  expect(sim.at(web)).toBe(web);
});
