// The whole infrastructure as the engine tells it: places inside places, at any depth.
import type { Schemas } from "./client";
import { placeName } from "./regions";
import { T } from "./text";
import { word } from "./words";

export type World = Schemas["World"];
export type WorldThing = Schemas["WorldThing"];
export type Place = Schemas["Place"];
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
    const p = this.places.get(x);
    return (p && placeName(p)) ?? this.things.get(x)?.name ?? x;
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

/** Names people can tell apart: in some clouds, many things share the project's name. */
export function titles(things: WorldThing[]): Map<string, string> {
  const count = (key: (t: WorldThing) => string) => {
    const n = new Map<string, number>();
    for (const t of things) n.set(key(t), (n.get(key(t)) ?? 0) + 1);
    return (t: WorldThing) => n.get(key(t))!;
  };
  const names = count((t) => `${t.source}\n${t.name}`), labels = count((t) => `${t.source}\n${t.name}\n${t.label}`);
  return new Map(things.map((t) => [t.id, names(t) === 1 ? (t.origin === "code" ? word(t.name) : t.name) : labels(t) === 1 ? word(t.label) : `${word(t.label)} ${t.name}`]));
}

/** Finds by name, kind, provider's address or place, best first. */
export function find(tree: Tree, text: string, words: (t: WorldThing) => string, limit = 12, called: (id: string) => string = (x) => tree.name(x)): { id: string; name: string; what: string; where: string }[] {
  const plain = (x: string) => x.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
  const wanted = plain(text).split(/\s+/).filter(Boolean);
  if (!wanted.length) return [];
  const where = (x: string) => tree.chain(x).slice(1).filter((y) => tree.places.has(y)).reverse().map((y) => tree.name(y)).join(" › ");
  const all = [
    ...tree.world.places.map((p) => ({ id: p.id, name: placeName(p), what: T.kind[p.kind] ?? p.kind, more: p.name, detail: 0 })),
    ...tree.world.things.map((t) => ({ id: t.id, name: called(t.id), what: words(t), more: `${t.name} ${t.address}`, detail: t.prominence === "detail" ? 1 : 0 })),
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
