import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { arrangeWorld, type Box, type WLink, type WPlace, type WThing } from "../src/design/world/layout";
import { farShapeOf, SHAPES, shapeOf } from "../src/design/world/shapes";

const places: WPlace[] = [{ id: "a", name: "A", parent: "" }, { id: "b", name: "B", parent: "a" }, { id: "c", name: "C", parent: "a" }, { id: "d", name: "D", parent: "" }];
const things: WThing[] = Array.from({ length: 90 }, (_, i) => ({ id: `t${i}`, name: `T${i}`, kind: SHAPES[i % 7]!, place: ["b", "c", "d"][i % 3]! }));
const links: WLink[] = Array.from({ length: 60 }, (_, i) => ({ from: `t${i}`, to: `t${i + 3}` }));
const apart = (a: Box, b: Box) => a.x + a.w <= b.x || b.x + b.w <= a.x || a.z + a.d <= b.z || b.z + b.d <= a.z;

describe("the world's layout", () => {
  const l = arrangeWorld(places, things, links);
  it("gives every place and thing a spot, inside what holds it", () => {
    expect(l.things.size).toBe(90);
    for (const t of things) { const b = l.things.get(t.id)!, p = l.places.get(t.place)!; expect(b.x >= p.x && b.z >= p.z && b.x + b.w <= p.x + p.w && b.z + b.d <= p.z + p.d).toBe(true); }
  });
  it("never puts two things on the same spot", () => {
    const all = [...l.things.values()];
    all.forEach((a, i) => all.slice(i + 1).forEach((b) => expect(apart(a, b)).toBe(true)));
  });
  it("keeps a big place close to a square", () => { const b = l.places.get("d")!; expect(Math.max(b.w / b.d, b.d / b.w)).toBeLessThan(3); });
  it("draws nothing for an empty world without failing", () => expect(arrangeWorld([], [], []).places.size).toBe(0));
});

it("keeps every 3D object light", () => { for (const k of SHAPES) expect(shapeOf(k).attributes.position!.count / 3, k).toBeLessThan(3000); });
it("has a very light shape of each for afar", () => { for (const k of SHAPES) expect(farShapeOf(k).attributes.position!.count / 3, k).toBeLessThan(200); });

describe("text stays readable", () => {
  const css = readFileSync(new URL("../src/design/tokens.css", import.meta.url), "utf8");
  const light = (hex: string) => { const [r, g, b] = [1, 3, 5].map((i) => { const s = parseInt(hex.slice(i, i + 2), 16) / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; }) as [number, number, number]; return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
  const value = (name: string, dark: number) => css.match(new RegExp(`--${name}: light-dark\\((#\\w{6}), (#\\w{6})\\)`))![dark + 1]!;
  it.each([["ink", "surface"], ["ink-2", "surface"], ["ink-2", "bg"], ["ink-3", "bg"], ["ink-3", "surface"], ["on-ink", "ink"], ["agent", "agent-soft"], ["on-agent", "agent"], ["warn", "warn-soft"], ["danger", "danger-soft"], ["on-danger", "danger"], ["ok", "ok-soft"]])("%s on %s, in both themes", (a, b) => {
    for (const dark of [0, 1]) { const [x, y] = [light(value(a, dark)), light(value(b, dark))].sort((p, q) => q - p) as [number, number]; expect((x + 0.05) / (y + 0.05)).toBeGreaterThanOrEqual(4.5); }
  });
});
