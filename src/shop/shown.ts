// What the page of the shop knows and may ask. The page around it answers: see host.ts.
import type { WPlace } from "../design/world/layout";

export interface Thing { id: string; name: string; kind: string; place: string; size?: string; why?: string; data?: string; backup?: boolean; public?: boolean; cost: number }
export interface Scene { places: WPlace[]; things: Thing[]; links: { from: string; to: string; share: number }[] }
export interface Check { errors: number; ms: number; why: string[]; loads: Record<string, number>; visits: Record<string, number>; flows: Record<string, number> }
export interface Step { title: string; text: string; button?: string; asks: { what: string; text: string }[]; cost: number; after: Scene }
export interface Plan { seq: number; request: string; understood: string; mustStayTrue: string; how: string; assumed: string; steps: Step[]; done: number; state: "proposed" | "running" | "finished" | "stopped"; yes: Record<number, string> }
export interface Moment { title: string; text: string; world: Scene; check: Check; cost: number }
export interface Shown { seq: number; ids: string[]; title: string; text: string }
export interface Everything { state: { now: Scene; plan?: Plan; past: Moment[]; shown: Shown }; check: Check; cost: number }

/** The page around the world: its colours, its language, and the only things the world may ask. */
export interface Host {
  onchange?: () => void;
  look(): { theme: "dark" | "light"; locale: string };
  /** Nothing when it is the same as what is known. */
  read(known: string): { known: string; all?: Everything };
  yes(plan: number, step: number): void;
  /** What the person looks at, so that "this" means something to Claude. */
  watching(text: string): void;
  /** False when Claude is already answering. */
  say(text: string): boolean;
}

/** The step whose yes is missing: 0 is the plan itself. sim.ts keeps the same rule. */
export function waits(p: Plan | undefined): number | undefined {
  if (!p || (p.state !== "proposed" && p.state !== "running") || p.done >= p.steps.length) return undefined;
  if (!p.yes[0]) return 0;
  return p.steps[p.done]!.asks.length && !p.yes[p.done + 1] ? p.done + 1 : undefined;
}
