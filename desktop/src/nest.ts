// The whole infrastructure in one picture: places inside places, at any depth.
import type { Schemas } from "./client";
import { arrange, around, block, connect, GAP, group, PAD, SIZE, TITLE, type Block, type Layout, type Link, type Path, type Place, type Rect, type Thing, type Zone } from "./layout";
import { T } from "./text";

export type World = Schemas["World"];
export type WorldThing = Schemas["WorldThing"];
/** Shows one project and environment, or one provider. */
export type Filter = { source?: string; provider?: string };

/** What holds what, for places and things together. */
export class Tree {
  readonly places: Map<string, Place>;
  readonly things: Map<string, WorldThing>;
  private readonly up = new Map<string, string>();
  constructor(readonly world: World) {
    this.places = new Map(world.places.map((p) => [p.id, p]));
    this.things = new Map(world.things.map((t) => [t.id, t]));
    for (const x of [...world.places, ...world.things]) this.up.set(x.id, x.parent ?? "");
  }
  /** From x itself to the widest place that holds it. */
  chain(x: string): string[] {
    const out: string[] = [];
    for (let y = x; y && this.up.has(y) && !out.includes(y); y = this.up.get(y)!) out.push(y);
    return out;
  }
  within(x: string, level: string) {
    return !level || this.chain(x).includes(level);
  }
  /** The nearest place around x, not x itself. */
  home(x: string) {
    return this.chain(x).slice(1).find((y) => this.places.has(y)) ?? "";
  }
  name(x: string) {
    return this.places.get(x)?.name ?? this.things.get(x)?.name ?? x;
  }
  providers(x: string) {
    return [...new Set(this.chain(x).map((y) => this.places.get(y)?.provider).filter((p) => p !== undefined && p !== ""))] as string[];
  }
}

export const INTERNET = "internet";

/** Keeps what the filter shows, and the places that lead to it. */
export function filtered(world: World, filter: Filter): World {
  if (!filter.source && !filter.provider) return world;
  const tree = new Tree(world);
  const things = world.things.filter((t) => t.id === INTERNET
    || ((!filter.source || t.source === filter.source) && (!filter.provider || tree.providers(t.id).includes(filter.provider))));
  const kept = new Set(things.flatMap((t) => tree.chain(t.id)));
  return { ...world, things, places: world.places.filter((p) => kept.has(p.id)), links: world.links.filter((l) => kept.has(l.from) && kept.has(l.to)) };
}

/** A place seen from afar is drawn as one block. */
const closed = (p: Place): Block => ({
  thing: {
    id: p.id, address: "", kind: "zone", provider: p.provider ?? "", type: "place", label: T.kind[p.kind] ?? p.kind, name: p.name,
    dataClass: "unknown", lifecycle: "present", prominence: "block", provenance: "declared", facts: [],
  },
  place: p, x: 0, z: 0, w: 2 * SIZE, d: 1.5 * SIZE, h: 1,
});

interface Piece extends Rect { blocks: Block[]; zones: Zone[]; depth: number }

function move(p: Piece, x: number, z: number, deeper = 0): Piece {
  const dx = x - p.x, dz = z - p.z;
  return {
    ...p, x, z, depth: p.depth + deeper,
    blocks: p.blocks.map((b) => ({ ...b, x: b.x + dx, z: b.z + dz })),
    zones: p.zones.map((a) => ({ ...a, x: a.x + dx, z: a.z + dz, level: a.level + deeper })),
  };
}

/** Lays pieces in rows, about as wide as a screen, always in the same order. */
function shelve(pieces: Piece[]): Piece {
  const area = pieces.reduce((sum, p) => sum + (p.w + GAP) * (p.d + GAP), 0);
  const wide = Math.max(Math.sqrt(area * 1.7), ...pieces.map((p) => p.w));
  const out: Piece = { x: 0, z: 0, w: 0, d: 0, blocks: [], zones: [], depth: 0 };
  let x = 0, z = 0, tall = 0;
  for (const p of pieces) {
    if (x > 0 && x + p.w > wide) {
      x = 0;
      z += tall + 2.2 * GAP;
      tall = 0;
    }
    const at = move(p, x, z);
    out.blocks.push(...at.blocks);
    out.zones.push(...at.zones);
    out.depth = Math.max(out.depth, p.depth);
    out.w = Math.max(out.w, x + p.w);
    out.d = Math.max(out.d, z + p.d);
    x += p.w + 2.2 * GAP;
    tall = Math.max(tall, p.d);
  }
  return out;
}

function plate(inside: Piece, zone: Pick<Zone, "id" | "label" | "place" | "plate">): Piece {
  const p = move(inside, PAD, PAD + 0.2, 1);
  const w = Math.max(p.w + 2 * PAD, 2 * SIZE + 2 * PAD, zone.label.length * 0.4 + PAD), d = Math.max(p.d, SIZE) + 2 * PAD + TITLE;
  return { x: 0, z: 0, w, d, depth: p.depth, blocks: p.blocks, zones: [{ ...zone, level: 0, x: 0, z: 0, w, d }, ...p.zones] };
}

/** From afar, a level shows its places and what is right inside. It opens more only while that leaves it nearly empty. */
const BUDGET = 60, SPARSE = 6;

export interface Nest extends Layout {
  /** What stands for x in this picture: itself, or the closed place that holds it. */
  shows(x: string): string | undefined;
}

export function nest(world: World, level = "", budget = BUDGET): Nest {
  const tree = new Tree(world);
  const places = group(world.places, (p) => (p.parent && (tree.places.has(p.parent) || tree.things.has(p.parent)) ? tree.places.has(p.parent) ? p.parent : tree.home(p.parent) : ""));
  const drawn = world.things.filter((t) => t.prominence !== "detail" && t.id !== INTERNET);
  const things = group(drawn, (t) => tree.home(t.id));
  // A network can be a level of its own: only what it holds is then shown.
  const network = tree.things.has(level);
  const start = network ? tree.home(level) : level;

  // Open the widest places first, and the smallest of them, while it stays readable.
  const open = new Set([start]);
  const size = (p: string) => (places.get(p)?.length ?? 0) + (things.get(p)?.length ?? 0);
  let shown = size(start);
  for (let ring = places.get(start) ?? [], first = true; ring.length && (first || shown < SPARSE); first = false) {
    const next: Place[] = [];
    for (const p of [...ring].sort((a, b) => size(a.id) - size(b.id) || (a.id < b.id ? -1 : 1))) {
      if (open.has(p.id) || size(p.id) === 0 || shown - 1 + size(p.id) > budget) continue;
      open.add(p.id);
      shown += size(p.id) - 1;
      next.push(...(places.get(p.id) ?? []));
    }
    ring = next;
  }

  const attached = group(world.links.filter((l) => l.kind === "attached_to"), (l) => l.from);
  const build = (at: string): Piece => {
    const own = (things.get(at) ?? []).filter((t) => !network || tree.within(t.id, level));
    const pieces: Piece[] = [];
    // Each project and environment has its own plate, so that production never mixes with a test.
    const sources = group(own, (t) => t.source ?? "");
    const order = world.sources.map((s) => s.id);
    for (const source of [...sources.keys()].sort((a, b) => order.indexOf(a) - order.indexOf(b))) {
      const list = sources.get(source)!;
      const l = arrange({ things: list, links: list.flatMap((t) => attached.get(t.id) ?? []) });
      // "No network" says nothing about an office: its things stand on its own plate.
      const zones = l.zones.filter((a) => a.thing || a.id !== "outside" || a.label !== T.noNetwork).map((a) => ({ ...a, look: a.level, id: a.thing ? a.id : `${at}|${source}|${a.id}` }));
      const p: Piece = { ...around([...l.blocks, ...zones]), blocks: l.blocks, zones, depth: 3 };
      const project = world.sources.find((s) => s.id === source);
      pieces.push(project ? plate(move(p, 0, 0), { id: `${at}|${source}`, label: `${project.name} / ${project.environment}`, plate: "source" }) : move(p, 0, 0));
    }
    if (!network) for (const p of [...(places.get(at) ?? [])].sort((a, b) => a.name.localeCompare(b.name, "en", { numeric: true }) || (a.id < b.id ? -1 : 1))) {
      if (open.has(p.id)) pieces.push(plate(build(p.id), { id: p.id, label: T.named(T.kind[p.kind] ?? p.kind, p.name), place: p, plate: "place" }));
      else {
        const b = closed(p);
        pieces.push({ x: 0, z: 0, w: b.w, d: b.d, blocks: [b], zones: [], depth: 0 });
      }
    }
    return shelve(pieces);
  };
  const { blocks, zones, depth } = build(start);
  for (const b of blocks) b.base = 0.1 * (depth + 1);

  const at = new Map<string, Rect>([...blocks.map((b) => [b.thing.id, b] as const), ...zones.map((a) => [a.thing?.id ?? a.place?.id ?? a.id, a] as const)]);
  const shows = (x: string): string | undefined => {
    const thing = tree.things.get(x);
    if (!at.has(x) && thing?.owner && thing.owner !== x) return shows(thing.owner);
    return tree.chain(x).find((y) => at.has(y));
  };

  // A link that leaves this level ends at its edge, with the name of where it goes.
  const bounds = around([...blocks, ...zones]);
  const SELF = "self"; // a link of this level as a whole
  at.set(SELF, bounds);
  const outer = new Map<string, string>();
  const edge = (x: string): string => {
    const here = new Set(tree.chain(level)), chain = tree.chain(x);
    const beyond = chain.findIndex((y) => here.has(y));
    return chain[(beyond < 0 ? chain.length : beyond) - 1] ?? x;
  };
  const ends: { link: Link; from: string; to: string }[] = [];
  const seen = new Set<string>();
  for (const link of world.links) {
    if (link.kind !== "routes_to" && link.kind !== "allows" && link.kind !== "connects") continue;
    const [from, to] = [link.from, link.to].map((x) => {
      const id = x === INTERNET ? undefined : x === level && level ? SELF : shows(x);
      return id ?? `out:${x === INTERNET ? INTERNET : edge(x)}`;
    }) as [string, string];
    if (from === to || (from.startsWith("out:") && to.startsWith("out:"))) continue;
    const key = `${from} ${to} ${link.kind} ${link.label ?? ""}`;
    if (seen.has(key)) continue;
    seen.add(key);
    for (const x of [from, to]) if (x.startsWith("out:")) outer.set(x, x.slice(4));
    ends.push({ link, from, to });
  }
  const outside = [...outer.values()].filter((x) => x !== INTERNET).sort();
  const rows = [...(outer.has(`out:${INTERNET}`) || (!level && tree.things.has(INTERNET)) ? [INTERNET] : []), ...outside];
  rows.forEach((x, i) => {
    const thing: Thing | undefined = tree.things.get(x), place = tree.places.get(x);
    const base = place ? closed(place) : thing && block(thing, 0, 0);
    if (!base) return;
    const b = { ...base, toward: x !== INTERNET, base: 0.1, w: SIZE, d: SIZE, x: bounds.x - 3 * GAP - SIZE, z: bounds.z + bounds.d / 2 - SIZE / 2 + (i - (rows.length - 1) / 2) * (SIZE + 2 * GAP) };
    blocks.push(b);
    at.set(`out:${x}`, b);
  });
  const named = (x: string) => (x === SELF ? level : x.replace("out:", ""));
  const paths: Path[] = [];
  for (const { link, from, to } of ends) {
    const a = at.get(from), b = at.get(to);
    if (a && b) paths.push({ link: { ...link, from: named(from), to: named(to) }, ...connect(a, b) });
  }
  return { blocks, zones: zones.sort((a, b) => a.level - b.level), paths, bounds: around([...blocks, ...zones]), shows: (x) => (x === INTERNET ? x : shows(x)) };
}

/** Finds by name, kind, provider's address or place, best first. */
export function find(tree: Tree, text: string, words: (t: WorldThing) => string, limit = 12): { id: string; name: string; what: string; where: string }[] {
  const plain = (x: string) => x.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
  const wanted = plain(text).split(/\s+/).filter(Boolean);
  if (!wanted.length) return [];
  const where = (x: string) => tree.chain(x).slice(1).filter((y) => tree.places.has(y)).reverse().map((y) => tree.name(y)).join(" › ");
  const all = [
    ...tree.world.places.map((p) => ({ id: p.id, name: p.name, what: T.kind[p.kind] ?? p.kind, more: "", detail: 0 })),
    ...tree.world.things.map((t) => ({ id: t.id, name: t.name, what: words(t), more: t.address, detail: t.prominence === "detail" ? 1 : 0 })),
  ];
  const hits = all.flatMap((x) => {
    const name = plain(x.name), what = plain(x.what), more = plain(x.more);
    let score = 3 * x.detail;
    let around: string | undefined;
    for (const w of wanted) {
      if (name.startsWith(w)) score += 0;
      else if (what.startsWith(w) || name.split(/[^\p{L}\p{N}]+/u).some((y) => y.startsWith(w))) score += 1;
      else if (name.includes(w)) score += 2;
      else if (what.includes(w) || more.includes(w)) score += 3;
      else if ((around ??= plain(where(x.id))).includes(w)) score += 5;
      else return [];
    }
    return [{ x, score }];
  });
  return hits.sort((a, b) => a.score - b.score || a.x.name.localeCompare(b.x.name) || (a.x.id < b.x.id ? -1 : 1)).slice(0, limit).map(({ x }) => ({ id: x.id, name: x.name, what: x.what, where: where(x.id) }));
}
