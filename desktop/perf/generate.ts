// A large made-up world. The seed is fixed, so every machine draws the same.
import type { Link, Scene, Thing } from "../src/layout";

const KINDS = ["compute", "compute", "compute", "database", "storage", "gateway", "other"] as const;

export function generated(size: number): Pick<Scene, "things" | "links"> {
  let seed = 42;
  const random = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 2 ** 32;
  };
  const base = { provider: "made-up", type: "made-up", dataClass: "unknown", provenance: "simulated", facts: [] } satisfies Partial<Thing>;
  const things: Thing[] = [{ ...base, id: "internet", address: "", kind: "network", label: "Everyone outside", name: "Internet", lifecycle: "declared", prominence: "block" }];
  const links: Link[] = [];
  const zones = Math.max(1, Math.round(size / 30));
  const networks = Math.max(1, Math.round(zones / 9));
  for (let n = 0; n < networks; n++)
    things.push({ ...base, id: `net${n}`, address: `net${n}`, kind: "zone", label: "Private network", name: `net-${n + 1}`, lifecycle: "declared", prominence: "zone" });
  const tiers = ["public", "private", "isolated"] as const;
  for (let z = 0; z < zones; z++) {
    const inside = Math.floor(z / 9) % networks, slot = z % 9;
    things.push({ ...base, id: `sub${z}`, address: `sub${z}`, kind: "zone", label: "Subnet", name: `subnet-${z + 1}`, parent: `net${inside}`,
      tier: tiers[slot % 3], zone: `zone-${"abc"[Math.floor(slot / 3)]}`, lifecycle: "declared", prominence: "zone" });
  }
  for (let i = 0; i < size; i++) {
    const kind = KINDS[Math.floor(random() * KINDS.length)]!;
    things.push({ ...base, id: `b${i}`, address: `b${i}`, kind, label: kind, name: `${kind}-${i + 1}`, parent: `sub${i % zones}`,
      lifecycle: random() < 0.2 ? "create" : "present", prominence: "block" });
  }
  for (let i = 0; i < (size * 4) / 3; i++) {
    // Mostly neighbours, as in real systems.
    const a = Math.floor(random() * size);
    const b = random() < 0.9 ? (a + zones * Math.floor(random() * 4) + Math.floor(random() * 3)) % size : Math.floor(random() * size);
    if (a !== b) links.push({ from: `b${a}`, to: `b${b}`, kind: "routes_to", provenance: "simulated" });
  }
  return { things, links };
}
