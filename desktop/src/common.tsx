// What the screens share: the world and its agents, one request at a time, and the choice of a place.
import { createContext, useContext, useMemo, useState, type ReactNode } from "react";
import type { Atlas } from "./atlas";
import type { Talks } from "./Ask";
import type { Schemas } from "./client";
import type { Bill } from "./costs";
import { Banner, Field, Select } from "./ds";
import type { Tree, World } from "./nest";
import { placeName } from "./regions";
import { T } from "./text";
import { TriangleAlert } from "lucide-react";

export type Agent = Schemas["Agent"];
/** Where one talks to an agent: here, with a key, or in its own program, over MCP. */
export type Kind = "ai" | "program";
/** The program of the AI in use, when there is only one. */
export const programName = (ai: Schemas["AIChoice"]) => { const l = ai.families.find((f) => f.id === ai.family)?.programs ?? []; return l.length === 1 ? l[0]!.name : undefined; };
export interface Shared {
  world: World; atlas: Atlas; tree: Tree; theme: string; status?: Schemas["Status"];
  agents: Agent[]; /** The one family of AI in use, and those that can be chosen. */ ai: Schemas["AIChoice"]; /** What waits for a decision: proposals, and what compared code would do. */ changes: Schemas["Change"][]; bill?: Bill; requests: Schemas["Request"][]; talks: Talks; /** What agents say they do now. */ work: Schemas["Work"][]; /** Who did what, the newest first. */ events: Schemas["Event"][];
  /** The made-up company: everything can be looked at, and nothing changed. */
  example: boolean;
  reload(): Promise<void>;
  onAsk(id: string, text: string, where: string): Promise<boolean>; onReset(id: string): void;
}
export const Everything = createContext<Shared | undefined>(undefined);
export const useAll = () => useContext(Everything)!;

export const Problem = ({ children }: { children: ReactNode }) => <div role="alert"><Banner tone="danger" icon={TriangleAlert}>{children}</Banner></div>;

/** Runs one request, reads the world again, and says what went wrong. */
export function useAttempt() {
  const { reload } = useAll(), [busy, setBusy] = useState(false), [problem, setProblem] = useState<string>();
  const attempt = async (work: () => Promise<unknown>) => {
    setBusy(true);
    setProblem(undefined);
    let fine = true;
    try {
      await work();
    } catch (e) {
      fine = false;
      setProblem((e as Error).message);
    }
    await reload();
    setBusy(false);
    return fine;
  };
  return { busy, attempt, said: problem && <Problem>{problem}</Problem> };
}

/** Every place, in its order and depth. With `own`, only those a person added, for what must not follow the code. */
export function PlaceField({ label, value, own, empty, not, current, onChange }: { label: string; value: string; empty?: string; own?: boolean; not?: string;
  /** What to call a value that is not in the list, such as a network, several places or one that is gone. */
  current?: string; onChange(id: string): void }) {
  const { tree } = useAll();
  const options = useMemo(() => {
    const byParent = new Map<string, World["places"]>();
    for (const p of tree.world.places) {
      const up = p.parent && tree.places.has(p.parent) ? p.parent : tree.home(p.id);
      byParent.set(up, [...(byParent.get(up) ?? []), p]);
    }
    const out: { value: string; label: string; depth: number }[] = [];
    const walk = (up: string, depth: number) => {
      for (const p of byParent.get(up) ?? []) {
        if (p.id === not) continue; // nor what is inside it
        if (!own || tree.chain(p.id).every((x) => tree.places.get(x)?.origin === "hand")) out.push({ value: p.id, label: placeName(p), depth });
        walk(p.id, depth + 1);
      }
    };
    walk("", 0);
    return out;
  }, [tree, own, not]);
  if (!options.length && !value) return null;
  const known = !value || options.some((o) => o.value === value);
  return <Field label={label}>{(p) => <Select id={p.id} label={label} value={value} onChange={onChange}
    options={[{ value: "", label: empty ?? (own ? T.byCode : T.top) }, ...(known ? [] : [{ value, label: current ?? T.gone }]), ...options]} />}</Field>;
}
