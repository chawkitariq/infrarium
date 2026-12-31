import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { move } from "./move";
import * as sim from "../src/sim";
import { shop } from "../src/rooms";
import { Talk } from "../src/talk";

type Call = (name: string, input?: Record<string, unknown>) => Promise<string>;
type Box = ConstructorParameters<typeof Talk>[1];
const open = (sample: () => Promise<Sample | null>, box: Box) => { const { room, desk } = shop(() => talk.tell()), talk = Object.assign(new Talk(sample, box, room), { desk }); return talk; };
/** A Claude whose moves are written in advance. */
const played = (...turns: ((call: Call, prompt: string) => string | Promise<string>)[]) => async (): Promise<Sample> => async (input, o) => {
  const call: Call = async (name, args = {}) => String(await o!.tools!.find((t) => t.name === name)!.execute(args));
  return { text: await turns.shift()!(call, input.at(-1)!.content), truncated: false, modelTierApplied: "complex" };
};
const memory = () => { const m = new Map<string, string>(); return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) }; };

describe("the shop", () => {
  it("follows the recorded rules, all along a random walk", () => {
    interface Trial { op: sim.Op; error?: boolean; asks?: sim.Ask[]; world: sim.World; now: sim.Check; peak: sim.Check; doubts?: string[] }
    const walks = JSON.parse(readFileSync(join(import.meta.dirname, "data/shop.json"), "utf8")) as Trial[][];
    let done = 0;
    for (const walk of walks) {
      let w = sim.first();
      for (const [i, x] of walk.entries()) {
        const at = `${i} ${JSON.stringify(x.op)}`;
        if (x.error) { expect(() => sim.doAll(w, [x.op], 400, sim.first()), at).toThrow(); continue; }
        const [n, asks] = sim.doAll(w, [x.op], 400, sim.first());
        expect(n, at).toEqual(x.world);
        expect(asks, at).toEqual(x.asks ?? []);
        for (const [mine, theirs] of [[sim.check(n), x.now], [sim.check(n, sim.PEAK), x.peak]] as const) {
          expect([mine.errors, mine.ms, mine.why, mine.loads], at).toEqual([theirs.errors, theirs.ms, theirs.why, theirs.loads]);
          for (const k of ["visits", "flows"] as const) for (const [id, v] of Object.entries(theirs[k])) expect(mine[k][id], at).toBeCloseTo(v, 6);
        }
        expect(sim.doubts(n), at).toEqual(x.doubts ?? []);
        w = n; done++;
      }
    }
    expect(done).toBeGreaterThan(80);
  });
});

describe("the conversation", () => {
  it("moves the shop, with a yes for the plan and another before deleting", async () => {
    const box = memory(), talk = open(played(
      async (call, prompt) => { expect(prompt).toContain("weekend evening: 960 visitors a minute"); expect(await call("plan_propose", move)).toMatch(/4\. .*NEEDS ITS OWN YES \(delete\)/); return "Je te propose de déménager petit à petit."; },
      async (call) => { expect(await call("plan_next", { yes: "vas-y" })).toMatch(/Step 3 of 4 done[\s\S]*waits for its own yes/); return "Tout est à Francfort. Je supprime Paris ?"; },
      async (call) => { expect(await call("plan_next", { yes: "oui, supprime" })).toMatch(/Every step is done/); await call("plan_close", { title: "Fini", text: "0 % d’erreurs" }); await call("precedent_keep", { place: "francfort", situation: "déménager", decision: "petit à petit.", reason: "sans coupure", result: "0 % d’erreurs" }); return "C’est fait."; },
    ), box);
    await talk.send("Déplace ma boutique de Paris à Francfort");
    expect(talk.desk.state.now.places).toHaveLength(2);
    await talk.send("Vas-y !");
    await talk.send("Oui, supprime.");
    expect(talk.desk.state.plan?.state).toBe("finished");
    expect(talk.desk.state.now.things.some((t) => t.id === "paris-orders")).toBe(false);
    expect(talk.trouble).toBeUndefined();
    const later = open(played(), box);
    expect(later.turns).toHaveLength(6);
    expect(later.desk.state.precedents[0]?.decision).toBe("petit à petit");
  });

  it("never takes a yes that the person did not say, or said too early", async () => {
    const talk = open(played(
      async (call) => { await call("plan_propose", move); await expect(call("plan_next", { yes: "vas-y" })).rejects.toThrow(/had not seen/); expect(await call("plan_next")).toMatch(/NOT DONE/); return "Voilà."; },
      async (call) => { await expect(call("plan_next", { yes: "vas-y" })).rejects.toThrow(/not the words/); return "Dis-moi."; },
      async (call) => { await call("plan_next", { yes: "ok" }); await expect(call("plan_next", { yes: "ok" })).rejects.toThrow(/had not seen/); return "Et Paris ?"; },
    ), undefined);
    await talk.send("Vas-y, déplace tout");
    await talk.send("Attends un peu");
    await talk.send("ok");
    expect(talk.desk.state.plan?.done).toBe(3);
  });

  it("starts over while Claude answers, and the late answer changes nothing", async () => {
    let go = () => {};
    const talk = open(played(async (call) => { await new Promise<void>((r) => { go = r; }); await expect(call("plan_propose", move)).rejects.toThrow(/stopped/); return "Trop tard"; }), undefined);
    const sent = talk.send("Déplace");
    await Promise.resolve(); await Promise.resolve();
    talk.again(); go(); await sent;
    expect([talk.turns.length, talk.busy, talk.desk.state.plan]).toEqual([0, false, undefined]);
  });

  it("says why Claude did not answer", async () => {
    const talk = open(async () => null, undefined);
    await talk.send("Bonjour");
    expect(talk.trouble).toBe("none");
    const limited = open(async () => async () => { throw { code: "rate_limited", message: "" }; }, undefined);
    await limited.send("Bonjour");
    expect([limited.trouble, limited.busy]).toEqual(["limit", false]);
  });
});
