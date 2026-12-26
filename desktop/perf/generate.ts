// A large made-up world. The seed is fixed, so every machine draws the same.
import type { WLink, WPlace, WThing } from "../src/ds/world/layout";

const KINDS = ["server", "server", "server", "database", "storage", "gateway", "app"] as const;

/** Clouds, regions and networks of thirty things, linked as real systems are: mostly to a neighbour. */
export function generated(size: number): { places: WPlace[]; things: WThing[]; links: WLink[] } {
  let seed = 42;
  const random = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 2 ** 32;
  };
  const networks = Math.max(1, Math.round(size / 30)), regions = Math.max(1, Math.round(networks / 6)), clouds = Math.max(1, Math.round(regions / 4));
  const places: WPlace[] = [
    ...Array.from({ length: clouds }, (_, i) => ({ id: `c${i}`, name: `cloud-${i + 1}`, parent: "" })),
    ...Array.from({ length: regions }, (_, i) => ({ id: `r${i}`, name: `region-${i + 1}`, parent: `c${i % clouds}` })),
    ...Array.from({ length: networks }, (_, i) => ({ id: `n${i}`, name: `network-${i + 1}`, parent: `r${i % regions}` })),
  ];
  const things: WThing[] = [{ id: "internet", name: "Internet", kind: "internet", place: "" }];
  for (let i = 0; i < size; i++) {
    const kind = KINDS[Math.floor(random() * KINDS.length)]!;
    things.push({ id: `b${i}`, name: `${kind}-${i + 1}`, kind, place: `n${i % networks}`, change: random() < 0.1 ? "add" : undefined, tone: random() < 0.02 ? "warn" : undefined });
  }
  const links: WLink[] = [];
  for (let i = 0; i < (size * 4) / 3; i++) {
    const a = Math.floor(random() * size), b = random() < 0.9 ? (a + networks * Math.floor(1 + random() * 3)) % size : Math.floor(random() * size);
    if (a !== b) links.push({ from: `b${a}`, to: `b${b}` });
  }
  return { places, things, links };
}
