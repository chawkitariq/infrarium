import { describe, expect, it } from "vitest";
import { arrange, type Block, type Rect, type Thing } from "./layout";
import { generated } from "../perf/generate";
import shop from "../../fixtures/shop-scene.json";
import type { Scene } from "./layout";

const scene = shop as unknown as Scene;
const holds = (a: Rect, b: Rect) => b.x >= a.x && b.z >= a.z && b.x + b.w <= a.x + a.w + 1e-6 && b.z + b.d <= a.z + a.d + 1e-6;
const overlap = (a: Rect, b: Rect) => a.x < b.x + b.w && b.x < a.x + a.w && a.z < b.z + b.d && b.z < a.z + a.d;

function sound(blocks: Block[]) {
  // Sweep along x, so that thousands of blocks stay quick.
  const list = [...blocks].sort((a, b) => a.x - b.x);
  list.forEach((a, i) => {
    for (let j = i + 1; j < list.length && list[j]!.x < a.x + a.w; j++)
      if (overlap(a, list[j]!)) throw new Error(`${a.thing.id} overlaps ${list[j]!.thing.id}`);
  });
}

describe("layout", () => {
  const l = arrange(scene);
  const block = (id: string) => l.blocks.find((b) => b.thing.id === id)!;
  const zone = (id: string) => l.zones.find((z) => z.id === id)!;

  it("shows every thing that is not a detail, once", () => {
    const shown = [...l.blocks.map((b) => b.thing.id), ...l.zones.flatMap((z) => (z.thing ? [z.thing.id] : []))].sort();
    expect(shown).toEqual(scene.things.filter((t) => t.prominence !== "detail").map((t) => t.id).sort());
    sound(l.blocks);
  });

  it("puts each block inside its subnet and network", () => {
    for (const b of l.blocks) if (b.thing.parent) expect(holds(zone(b.thing.parent), b), b.thing.id).toBe(true);
  });

  it("stretches the load balancer over both zones and keeps the bucket outside", () => {
    expect(block("aws_lb.main").d).toBeGreaterThan(block("aws_instance.web[0]").d * 2);
    expect(holds(zone("outside"), block("aws_s3_bucket.images"))).toBe(true);
    expect(block("internet").x).toBeLessThan(zone("module.network.aws_vpc.main").x);
  });

  it("does not depend on the order of the input", () => {
    const mixed = { things: [...scene.things].reverse(), links: scene.links };
    expect(arrange(mixed).blocks).toEqual(l.blocks);
  });

  it("places thousands of blocks without overlap", () => {
    const big = arrange(generated(3000));
    expect(big.blocks).toHaveLength(3001);
    sound(big.blocks);
  });

  it("copes with nothing and with a lonely server", () => {
    expect(arrange({ things: [], links: [] }).blocks).toEqual([]);
    const one = { ...scene.things.find((t: Thing) => t.id === "aws_instance.web[0]")!, parent: undefined };
    expect(arrange({ things: [one], links: [] }).zones[0]!.label).toBe("No network");
    expect(arrange({ things: [{ ...one, tier: "unknown" }], links: [] }).zones[0]!.label).toBe("Network not known");
  });
});
