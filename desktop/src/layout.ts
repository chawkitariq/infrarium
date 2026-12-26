// One deterministic layout, shared by the 3D and the 2D view.
// x goes from public to data, z goes through the availability zones.
import type { components } from "./api";
import { T } from "./text";
import { word } from "./words";

export type Scene = components["schemas"]["Scene"];
export type Thing = components["schemas"]["Thing"];
export type Link = components["schemas"]["Link"];

export interface Rect { x: number; z: number; w: number; d: number }
/** A block stands for a thing, or for a place that is closed, seen from afar. */
export interface Block extends Rect { thing: Thing; h: number; base?: number; place?: Place; toward?: boolean }
/** level is how deep the plate is; plate is how it looks, when it is not a network. */
export interface Zone extends Rect { id: string; label: string; level: number; look?: number; thing?: Thing; place?: Place; plate?: "place" | "source" }
export type Place = components["schemas"]["Place"];
export interface Path { link: Link; from: [number, number]; to: [number, number] }
export interface Layout { blocks: Block[]; zones: Zone[]; paths: Path[]; bounds: Rect }

export const SIZE = 2.2, GAP = 1.2, PAD = 1, TITLE = 1.1, LANE = SIZE + GAP;
const HEIGHT: Partial<Record<Thing["kind"], number>> = { database: 2.4, compute: 1.8, balancer: 1.1, storage: 1.3, gateway: 0.9 };
const TIERS = ["public", "private", "isolated", "unknown"];
const NO_ZONE = "";

export const byName = (a: Thing, b: Thing) => a.name.localeCompare(b.name, "en", { numeric: true }) || (a.id < b.id ? -1 : 1);

export function group<X>(list: X[], key: (x: X) => string) {
  const out = new Map<string, X[]>();
  for (const x of list) {
    const k = key(x);
    const g = out.get(k);
    if (g) g.push(x);
    else out.set(k, [x]);
  }
  return out;
}

/** Names people can tell apart: in AWS, many things share the project's name. */
export function titles(things: Thing[]): Map<string, string> {
  const names = group(things, (t) => t.name), labels = group(things, (t) => t.label);
  return new Map(things.map((t) => [t.id, names.get(t.name)!.length === 1 ? t.name : labels.get(t.label)!.length === 1 ? word(t.label) : `${word(t.label)} ${t.name}`]));
}

const columns = (n: number) => Math.max(1, Math.ceil(Math.sqrt(n)));
const span = (n: number) => n * SIZE + (n - 1) * GAP;

function grid(things: Thing[], x: number, z: number): Block[] {
  const c = columns(things.length);
  return things.map((thing, i) => block(thing, x + (i % c) * LANE, z + Math.floor(i / c) * LANE));
}

export const block = (thing: Thing, x: number, z: number, d = SIZE): Block => ({ thing, x, z, w: SIZE, d, h: HEIGHT[thing.kind] ?? 1.4 });

export function arrange(scene: Pick<Scene, "things" | "links">): Layout {
  const blocks: Block[] = [];
  const zones: Zone[] = [];
  const things = scene.things.filter((t) => t.prominence !== "detail").sort(byName);
  const ids = new Map(things.map((t) => [t.id, t]));
  const children = group(things, (t) => (t.parent && ids.has(t.parent) ? t.parent : ""));
  const attached = group(scene.links.filter((l) => l.kind === "attached_to"), (l) => l.from);

  let z = 0;
  let right = 0;
  for (const net of (children.get("") ?? []).filter((t) => t.prominence === "zone")) {
    const inside = children.get(net.id) ?? [];
    const subnets = inside.filter((t) => t.prominence === "zone");
    const rows = [...new Set(subnets.map((s) => s.zone ?? NO_ZONE))].sort();
    const tiers = TIERS.filter((t) => subnets.some((s) => (s.tier ?? "unknown") === t));
    const placed = new Set<string>();

    // Things attached to several subnets of one tier stretch across the zones.
    const lanes = new Map<string, { thing: Thing; rows: number[] }[]>();
    for (const t of inside.filter((x) => x.prominence === "block")) {
      const on = (attached.get(t.id) ?? []).map((l) => ids.get(l.to)).filter((s) => s !== undefined && s.parent === net.id);
      if (!on.length) continue;
      const tier = on[0]!.tier ?? "unknown";
      const touched = on.filter((s) => (s!.tier ?? "unknown") === tier).map((s) => rows.indexOf(s!.zone ?? NO_ZONE));
      lanes.set(tier, [...(lanes.get(tier) ?? []), { thing: t, rows: touched }]);
      placed.add(t.id);
    }

    const cell = (tier: string, row: string) => subnets.filter((s) => (s.tier ?? "unknown") === tier && (s.zone ?? NO_ZONE) === row);
    const content = (s: Thing) => (children.get(s.id) ?? []).filter((t) => t.prominence === "block");
    const width = (s: Thing) => 2 * PAD + span(columns(content(s).length));
    const depth = (s: Thing) => {
      const n = content(s).length;
      return 2 * PAD + TITLE + span(Math.max(1, Math.ceil(n / columns(n))));
    };
    const laneWidth = (tier: string) => (lanes.get(tier)?.length ?? 0) * LANE;
    const cellWidth = (tier: string, row: string) => {
      const list = cell(tier, row);
      const free = list.reduce((sum, s) => sum + width(s), 0) + Math.max(0, list.length - 1) * GAP;
      // A subnet holding only a stretched block needs no room of its own.
      const bare = laneWidth(tier) > 0 && list.length === 1 && content(list[0]!).length === 0;
      return bare ? laneWidth(tier) - GAP + 2 * PAD : laneWidth(tier) + free;
    };
    const tierWidth = new Map(tiers.map((t) => [t, Math.max(...rows.map((r) => cellWidth(t, r)))]));
    const rowDepth = rows.map((r) => Math.max(...subnets.filter((s) => (s.zone ?? NO_ZONE) === r).map(depth)));

    const x0 = 0, inner = x0 + 2 * PAD;
    const netWidth = [...tierWidth.values()].reduce((a, b) => a + b + GAP, 0) - (tiers.length ? GAP : 0) + 2 * PAD;
    let rz = z + PAD + TITLE;
    const rowZ: number[] = [];
    rows.forEach((row, i) => {
      rowZ.push(rz + TITLE);
      const d = rowDepth[i]! + TITLE + PAD;
      zones.push({ id: `${net.id}/${row}`, label: row === NO_ZONE ? T.unknownZone : T.zoneName(row), level: 1, x: x0 + PAD, z: rz, w: netWidth, d });
      let cx = inner;
      for (const tier of tiers) {
        const list = cell(tier, row);
        let sx = cx;
        list.forEach((s, n) => {
          const lane = n === 0 ? laneWidth(tier) : 0;
          const w = n === list.length - 1 ? cx + tierWidth.get(tier)! - sx : lane + width(s);
          zones.push({ id: s.id, label: s.name, level: 2, thing: s, x: sx, z: rowZ[i]!, w, d: rowDepth[i]! });
          blocks.push(...grid(content(s), sx + PAD + lane, rowZ[i]! + PAD));
          sx += w + GAP;
        });
        cx += tierWidth.get(tier)! + GAP;
      }
      rz += d + GAP;
    });

    let cx = inner;
    for (const tier of tiers) {
      (lanes.get(tier) ?? []).forEach(({ thing, rows: on }, n) => {
        const first = Math.min(...on), last = Math.max(...on);
        const top = rowZ[first]! + PAD;
        blocks.push(block(thing, cx + PAD + n * LANE, top, rowZ[last]! + PAD + SIZE - top));
      });
      cx += tierWidth.get(tier)! + GAP;
    }

    // What belongs to the network but to no known subnet.
    const rest = inside.filter((t) => t.prominence === "block" && !placed.has(t.id));
    let w = Math.max(rows.length ? netWidth + 2 * PAD : 0, 8);
    if (rest.length) {
      blocks.push(...grid(rest, x0 + PAD, rz));
      w = Math.max(w, span(columns(rest.length)) + 2 * PAD);
      rz += span(Math.ceil(rest.length / columns(rest.length))) + GAP;
    }
    const d = Math.max(rz - z, 5);
    zones.push({ id: net.id, label: T.named(word(net.label), net.name), level: 0, thing: net, x: x0, z, w, d });
    right = Math.max(right, w);
    z += d + 2 * GAP;
  }

  const loose = (children.get("") ?? []).filter((t) => t.prominence === "block");
  // Known to be in some network, but the files do not say which.
  const lost = loose.filter((t) => t.tier === "unknown");
  const people = loose.filter((t) => t.id === "internet");
  const outside = loose.filter((t) => t.id !== "internet" && t.tier !== "unknown");
  const tall = Math.max(z - 2 * GAP, 0);
  for (const [id, label, list] of [["lost", T.unknownNetwork, lost], ["outside", right ? T.outsideNetwork : T.noNetwork, outside]] as const) {
    if (!list.length) continue;
    const c = tall ? Math.max(columns(list.length) - 1, 1) : columns(list.length);
    const x = right ? right + 2 * GAP : 0, w = Math.max(span(c) + 2 * PAD, 6);
    list.forEach((t, i) => blocks.push(block(t, x + PAD + (i % c) * LANE, PAD + Math.floor(i / c) * LANE)));
    zones.push({ id, label, level: 0, x, z: 0, w, d: span(Math.ceil(list.length / c)) + 2 * PAD + TITLE });
    right = x + w;
  }
  const middle = Math.max(tall, SIZE) / 2 - SIZE / 2;
  people.forEach((t, i) => blocks.push(block(t, -4 * GAP - SIZE, middle + i * LANE)));

  const at = new Map<string, Rect>([...blocks.map((b) => [b.thing.id, b] as const), ...zones.map((a) => [a.id, a] as const)]);
  const paths: Path[] = [];
  for (const link of scene.links) {
    if (link.kind !== "routes_to" && link.kind !== "allows") continue;
    const a = at.get(link.from), b = at.get(link.to);
    if (a && b && a !== b) paths.push({ link, ...connect(a, b) });
  }
  return { blocks, zones: zones.sort((a, b) => a.level - b.level), paths, bounds: around([...blocks, ...zones]) };
}

/** The shortest straight line between the edges of two rectangles. */
export function connect(a: Rect, b: Rect) {
  const axis = (a0: number, a1: number, b0: number, b1: number): [number, number] => {
    if (a1 < b0) return [a1, b0];
    if (b1 < a0) return [a0, b1];
    const m = (Math.max(a0, b0) + Math.min(a1, b1)) / 2;
    return [m, m];
  };
  const [fx, tx] = axis(a.x, a.x + a.w, b.x, b.x + b.w);
  const [fz, tz] = axis(a.z, a.z + a.d, b.z, b.z + b.d);
  return { from: [fx, fz] as [number, number], to: [tx, tz] as [number, number] };
}

export function around(list: Rect[]): Rect {
  if (!list.length) return { x: 0, z: 0, w: 10, d: 10 };
  const x = Math.min(...list.map((r) => r.x)), z = Math.min(...list.map((r) => r.z));
  return { x, z, w: Math.max(...list.map((r) => r.x + r.w)) - x, d: Math.max(...list.map((r) => r.z + r.d)) - z };
}
