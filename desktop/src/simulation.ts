// A change as the world shows it: now, and after. The engine works out what happens.
import { Atlas } from "./atlas";
import type { Schemas } from "./client";
import type { Sure, WLink, WThing } from "./ds/world/layout";
import { INTERNET, type World } from "./nest";

export type Preview = Schemas["ChangePreview"];
export interface Mark { change: NonNullable<WThing["change"]>; sure: Sure; hit?: Schemas["Hit"]["what"] }
const LOOK = { delete: "remove", replace: "edit", create: "add", update: "edit" } as const;
/** Of two changes to the same thing, the one that shows. */
const RANK = { remove: 3, add: 2, edit: 1 };

export class Simulation {
  readonly atlas: Atlas;
  /** What each drawn thing or place becomes. Empty for the world of now. */
  readonly marks = new Map<string, Mark>();
  /** What happens to each thing, in the order it would. */
  readonly steps: Preview["effects"];

  constructor(readonly preview: Preview, readonly after: boolean) {
    const does = new Map(preview.effects.map((e) => [e.id, e.does])), made = (id: string) => does.get(id) === "create";
    const world: World = { ...preview.world,
      // How it stands against its code is another subject than this change.
      things: preview.world.things.filter((t) => after || !made(t.id)).map((t) => (does.has(t.id) && !made(t.id) ? { ...t, lifecycle: "present" } : t)),
      places: preview.world.places.filter((p) => after || !made(p.id)),
      links: preview.world.links.filter((l) => after || l.change !== "added") };
    this.atlas = new Atlas(world);
    const drawn = (id: string) => this.atlas.drawn(id), zones = new Set(preview.world.things.filter((t) => t.prominence === "zone").map((t) => t.id)), details = new Set(preview.world.things.filter((t) => t.prominence === "detail" || (zones.has(t.id) && t.parent && zones.has(t.parent))).map((t) => t.id));
    // What a person knows by its name comes before its settings.
    const plain = (id: string) => (details.has(id) ? 1 : 0);
    // Places that the world draws as one are told as one.
    this.steps = preview.effects.filter((e) => (this.atlas.spot(e.id)?.id ?? e.id) === e.id).sort((a, b) => plain(a.id) - plain(b.id));
    if (!after) return;
    for (const e of preview.effects) {
      const on = drawn(e.id);
      if (!on) continue;
      const m: Mark = { change: on === e.id ? LOOK[e.does] : "edit", sure: e.certainty }, old = this.marks.get(on);
      if (!old || RANK[m.change] > RANK[old.change]) this.marks.set(on, m);
    }
    for (const h of preview.hits) {
      const on = drawn(h.id);
      if (on) this.marks.set(on, { ...(this.marks.get(on) ?? { change: "edit", sure: "estimated" }), hit: h.what });
    }
  }
  /** Where a step is seen in the world: a link is seen at what it reaches. */
  at(id: string): string {
    const l = this.preview.world.links.find((x) => x.id === id);
    return l ? (l.to === INTERNET ? l.from : l.to) : id;
  }
  /** The look of a link. What is only estimated is dashed. */
  tone(l: World["links"][number]): WLink["tone"] {
    if (!this.after || !l.change) return undefined;
    if (l.change === "cut") return "cut";
    return this.preview.effects.some((e) => (e.id === l.from || e.id === l.to) && e.certainty === "calculated") ? "plan" : "agent";
  }
  /** How well the whole is known: as well as its least known part. */
  get sure(): Sure {
    const all = this.preview.effects.map((e) => e.certainty);
    return all.includes("unknown") ? "unknown" : all.includes("estimated") || !all.length ? "estimated" : "calculated";
  }
}
