// What the engine tells, as the world shows it: few places to go into, each with the things it holds.
import { AppWindow, Archive, Box, Boxes, Briefcase, Building2, Cloud, Database, FileCode2, Folder, Globe, KeyRound, MapPin, Network, Router, Server, Shield, Split, type LucideIcon } from "lucide-react";
import type { WLink, WPlace, WThing } from "./ds/world/layout";
import type { ShapeKind } from "./ds/world/shapes";
import type { Simulation } from "./simulation";
import { INTERNET, titles, Tree, type Place, type World, type WorldThing } from "./nest";
import { placeName } from "./regions";
import { T } from "./text";
import { word } from "./words";

export type Lens = "simple" | "access" | "cost" | "state";
export interface Spot extends WPlace { icon: LucideIcon; what: string; /** Things inside, at any depth */ count: number; open: number; alert?: string; /** In the code only: it does not exist yet */ planned?: boolean }

const ICON: Record<Place["kind"], LucideIcon> = { cloud: Cloud, account: Briefcase, region: MapPin, site: Building2, host: Server, network: Network, group: Folder, service: Boxes, code: FileCode2 };
const SHAPE: Partial<Record<WorldThing["kind"], ShapeKind>> = { compute: "server", database: "database", storage: "storage", network: "gateway", gateway: "gateway", balancer: "balancer", policy: "firewall" };
const APPS = new Set(["Web app", "Function", "Container service"]);
export const shapeOfThing = (t: Pick<WorldThing, "id" | "kind" | "label">): ShapeKind => (t.id === INTERNET ? "internet" : t.label === "Domain name" ? "other" : APPS.has(t.label) ? "app" : SHAPE[t.kind] ?? "other");

const THING: Partial<Record<WorldThing["kind"], LucideIcon>> = { compute: Server, database: Database, storage: Archive, network: Network, gateway: Router, balancer: Split, policy: Shield, identity: KeyRound, other: Box };
export const iconOf = (t: Pick<WorldThing, "id" | "kind" | "label">): LucideIcon => (t.id === INTERNET ? Globe : APPS.has(t.label) ? AppWindow : THING[t.kind] ?? Box);

/** Why a thing needs a look, in words. What is normal says nothing. */
export const trouble = (t: WorldThing): string | undefined => (t.problem ? T.noAnswerShort : t.lifecycle === "update" || t.lifecycle === "replace" || t.lifecycle === "delete" ? T.life[t.lifecycle] : undefined);

export class Atlas {
  readonly tree: Tree;
  readonly spots = new Map<string, Spot>();
  /** What is drawn as an object. */
  readonly blocks: WorldThing[];
  readonly called: Map<string, string>;
  /** Ports that anyone outside can reach, for each thing. */
  readonly open = new Map<string, Set<string>>();
  /** Why a drawn thing needs a look: its own state, or that of a detail that belongs to it. */
  readonly why = new Map<string, string>();
  private readonly as = new Map<string, string>();
  private readonly at = new Map<string, string>();

  constructor(world: World) {
    const tree = (this.tree = new Tree(world));
    this.called = titles(world.things.filter((t) => t.prominence !== "detail"));
    this.blocks = world.things.filter((t) => t.prominence === "block");
    for (const l of world.links) if (l.kind === "allows" && l.from === INTERNET) this.open.set(l.to, (this.open.get(l.to) ?? new Set()).add(l.label ?? "port not known"));
    // A network inside a network is a detail: its things stand in the outer one.
    const outer = (id: string) => tree.places.has(id) || (tree.things.get(id)?.prominence === "zone" && !tree.chain(id).slice(1).some((x) => tree.things.get(x)?.prominence === "zone"));
    const holder = (chain: string[]) => chain.find(outer) ?? "";
    const spot = (id: string, name: string, parent: string, icon: LucideIcon, what: string) => void this.spots.set(id, { id, name, parent, icon, what, count: 0, open: 0 });
    for (const p of world.places) spot(p.id, p.origin === "code" ? word(placeName(p)) : p.name, holder(tree.chain(p.id).slice(1)), ICON[p.kind], T.kind[p.kind] ?? p.kind);
    for (const t of world.things) if (outer(t.id) && !tree.places.has(t.id)) spot(t.id, t.name, holder(tree.chain(t.id).slice(1)), Network, T.kind.network!);
    for (const t of world.things) if (t.prominence !== "detail" && !this.spots.has(t.id)) this.at.set(t.id, holder(tree.chain(t.id).slice(1)));

    // Projects and environments that share a place stay apart, so that production never mixes with a test.
    const mixed = new Map<string, Map<string, string[]>>();
    for (const t of world.things) if (t.source && (this.spots.has(t.id) || t.prominence === "block")) {
      const up = this.spots.get(t.id)?.parent ?? this.at.get(t.id)!, by = mixed.get(up) ?? new Map<string, string[]>();
      by.set(t.source, [...(by.get(t.source) ?? []), t.id]);
      mixed.set(up, by);
    }
    for (const [up, by] of mixed) if (by.size > 1) for (const [source, ids] of by) {
      const s = world.sources.find((x) => x.id === source), id = `${source}@${up}`;
      spot(id, s ? `${s.name} / ${s.environment}` : source, up, FileCode2, T.source);
      for (const x of ids) if (this.spots.has(x)) this.spots.get(x)!.parent = id; else this.at.set(x, id);
    }

    // A place of the code that only leads to one other is not worth a stop.
    const inside = new Map<string, string[]>(), own = new Set(this.at.values());
    for (const s of this.spots.values()) inside.set(s.parent, [...(inside.get(s.parent) ?? []), s.id]);
    const code = (id: string) => tree.places.get(id)?.origin === "code";
    for (const id of [...inside.keys()]) {
      const s = this.spots.get(id), [only, ...more] = inside.get(id)!;
      if (!s || !only || more.length || own.has(id) || !code(id) || !code(only)) continue;
      const next = this.spots.get(only)!;
      Object.assign(next, { name: `${s.name} · ${next.name}`, parent: s.parent, icon: s.icon });
      this.spots.delete(id);
      this.as.set(id, only);
      inside.set(s.parent, inside.get(s.parent)!.map((x) => (x === id ? only : x)));
    }
    for (const t of this.blocks) for (const up of this.path(this.place(t.id))) {
      const s = this.spots.get(up)!;
      if (t.id !== INTERNET) s.count++;
      if (this.open.has(t.id)) s.open++;
    }
    // A rule or a network that differs is not drawn by itself, so what it belongs to says it.
    for (const t of [...this.blocks, ...world.things.filter((x) => x.prominence !== "block")]) {
      const why = trouble(t), on = this.drawn(t.id);
      const net = this.spots.get(t.id);
      if (net) net.planned = t.lifecycle === "create";
      if (!why || !on) continue;
      const said = T.named(this.name(t.id), why.toLowerCase()), isSpot = this.spots.has(on);
      if (!isSpot && !this.why.has(on)) this.why.set(on, on === t.id ? why : said);
      for (const up of this.path(isSpot ? on : this.place(on))) this.spots.get(up)!.alert ??= said;
    }
  }

  /** The place that stands for an id: itself, or the one it was joined with. Nothing when there is none. */
  spot(id: string): Spot | undefined {
    let x = id;
    while (this.as.has(x)) x = this.as.get(x)!;
    return this.spots.get(x);
  }
  /** Every id that this place stands for. */
  joined = (id: string) => [id, ...[...this.as.keys()].filter((x) => this.spot(x)?.id === id)];
  /** The place to go to, to see x. */
  place(x: string): string {
    const t = this.tree.things.get(x);
    if (t?.owner && t.prominence === "detail" && t.owner !== x) return this.place(t.owner);
    if (this.at.has(x)) return this.at.get(x)!;
    if (this.spots.has(x)) return this.spots.get(x)!.parent;
    for (const up of this.tree.chain(x)) { const s = this.spot(up); if (s) return s.id; }
    return "";
  }
  /** The object or place that stands for x in the world. */
  drawn(x: string): string | undefined {
    const t = this.tree.things.get(x);
    if (t?.prominence === "block") return x;
    if (t?.prominence === "detail" && t.owner && t.owner !== x) return this.drawn(t.owner);
    return this.spot(x)?.id ?? (this.tree.chain(x).length ? this.place(x) || undefined : undefined);
  }
  /** From the widest place to this one. */
  path(id: string): string[] {
    const out: string[] = [];
    for (let s = this.spot(id); s && !out.includes(s.id); s = this.spots.get(s.parent)) out.unshift(s.id);
    return out;
  }
  within = (x: string, level: string) => !level || x === level || this.path(this.spots.has(x) ? x : this.place(x)).includes(level);
  name = (x: string): string => this.spot(x)?.name ?? this.called.get(x) ?? this.tree.name(x);
  where = (x: string) => this.path(this.place(x)).map(this.name).join(" › ");
  /** The closest place that holds them all. */
  common(ids: string[]): string {
    const [first = [], ...rest] = ids.map((x) => this.path(this.place(x)));
    let i = 0;
    while (i < first.length && rest.every((p) => p[i] === first[i])) i++;
    return first[i - 1] ?? "";
  }
  has = (x: string) => this.spots.has(x) || this.tree.chain(x).length > 0;
}

/** Things and links of the world for one way of looking at it. */
export function picture(atlas: Atlas, lens: Lens, draft?: WThing, sim?: Simulation): { places: WPlace[]; things: WThing[]; links: WLink[] } {
  const things: WThing[] = atlas.blocks.map((t) => ({
    id: t.id, name: atlas.name(t.id), kind: shapeOfThing(t), place: atlas.place(t.id),
    // While a change is looked at, its own marks are the only ones.
    ...(sim ? { change: sim.marks.get(t.id)?.change, sure: sim.marks.get(t.id)?.sure, tone: sim.marks.get(t.id)?.hit && "warn" as const } : {
    change: t.suggested || t.lifecycle === "create" ? "add" : undefined,
    tone: lens === "access" ? (atlas.open.has(t.id) ? "warn" : undefined) : lens === "cost" ? undefined : atlas.why.has(t.id) ? "warn" : undefined,
    }),
  }));
  const links = new Map<string, WLink>(), blocks = new Set(atlas.blocks.map((t) => t.id)), reach: [string, string][] = [];
  for (const l of atlas.tree.world.links) {
    if (lens === "access" ? l.kind !== "allows" : l.kind !== "routes_to" && l.kind !== "connects" && (l.kind !== "allows" || l.from === INTERNET)) continue;
    const from = atlas.drawn(l.from), to = atlas.drawn(l.to);
    if (!from || !to || from === to) continue;
    // Who may reach what completes the picture, such as the servers that use a database.
    if (l.kind === "allows" && lens !== "access") {
      if (!sim?.tone(l)) { if (blocks.has(from) && blocks.has(to)) reach.push([from, to]); continue; }
    }
    const tone = sim ? sim.tone(l) : l.suggested ? "agent" : lens === "access" && l.from === INTERNET ? "warn" : undefined, key = `${from}\n${to}`;
    if (!links.has(key) || tone === "warn" || (sim && links.get(key)!.tone && !tone)) links.set(key, { from, to, tone });
  }
  for (const [from, to] of reach) if (!links.has(`${from}\n${to}`) && !links.has(`${to}\n${from}`)) links.set(`${from}\n${to}`, { from, to });
  return { places: [...atlas.spots.values()].map(({ id, name, parent }) => ({ id, name, parent })), things: draft ? [...things, draft] : things, links: [...links.values()] };
}
