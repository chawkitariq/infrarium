// What Claude may do with the shop, as plain functions: no screen.
import * as sim from "./sim";
import type { Op, Precedent, State } from "./sim";

export interface Tool { name: string; doing: string; description: string; inputSchema: { type: "object"; properties: Record<string, unknown>; required?: string[] }; run(input: Record<string, unknown>, signal?: AbortSignal): string | Promise<string> }
/** The state, and the last message of the person with what was waiting for a yes when they sent it. */
export interface Desk { state: State; said: string; asked?: { plan: number; step: number }; changed(): void }

const str = (v: unknown) => (typeof v === "string" ? v.trim() : ""), text = (description: string) => ({ type: "string", description });
const plain = (s: string) => s.toLocaleLowerCase().replace(/[’']/g, "'").replace(/[\s.,!?;:«»"“”]+/g, " ").trim();

/** Everything there is now, in words. Claude reads it before each answer. */
export function read(s: State): string {
  const w = s.now, c = sim.check(w), out = [`Simulated shop. ${sim.costOf(w)} dollars a month, budget ${s.budget}. Now: ${c.errors.toFixed(1)}% errors, ${c.ms} ms a page.`];
  const list = (at: string) => {
    for (const t of w.things.filter((x) => x.place === at)) out.push(`  - ${t.name} (id ${t.id}): ${t.kind}${t.size ? ` ${t.size}` : ""}${t.kind === sim.VISITORS ? "" : `, ${t.cost} dollars a month`}${c.loads[t.id] === undefined ? "" : `, ${c.loads[t.id]}% busy`}${t.data ? `, holds data "${t.data}"` : ""}${t.follows ? ` copied from ${t.follows}` : ""}${t.backup ? ", backup" : ""}${t.public ? ", OPEN TO ANYONE" : ""}${t.why ? `. Why: ${t.why}` : ""}`);
  };
  out.push("Outside:"); list("");
  for (const p of w.places) { out.push(`${p.name} (id ${p.id}${p.parent ? `, in ${p.parent}` : ""}):`); list(p.id); }
  out.push("Links, from what asks to what answers:", ...w.links.map((l) => { const n = c.flows[`${l.from}>${l.to}`] ?? 0; return `  - ${l.from} > ${l.to}${n ? `, ${(n * 100).toFixed(0)}% of the visitors` : ""}`; }));
  out.push("Over a week, for the shop as it is now:", ...sim.WEEK.map(([name, times]) => { const m = sim.check(w, times); return `  - ${name}: ${m.visits[sim.VISITORS]!.toFixed(0)} visitors a minute, ${m.ms} ms a page, ${m.errors.toFixed(1)}% errors${m.why.length ? `. ${m.why.join("; ")}` : ""}`; }));
  const d = sim.doubts(w);
  if (d.length) out.push("What a careful colleague would point out:", ...d.map((x) => `  - ${x}`));
  if (s.plan) {
    out.push(`Plan ${s.plan.state}, ${s.plan.done} of ${s.plan.steps.length} steps done: ${s.plan.request}`);
    if (s.plan.state === "proposed" || s.plan.state === "running") out.push(...s.plan.steps.map((x, i) => `  ${i + 1}. ${x.title}${i < s.plan!.done ? " (done)" : ""}`));
    const q = waiting(s);
    if (q) out.push(q);
  }
  out.push(s.precedents.length ? "Precedents. Each holds only where it was born: elsewhere, ask the person first." : "Precedents: none yet.");
  for (const p of s.precedents) out.push(`  ${p.id}. In ${p.place}, when ${p.situation}: ${p.decision}. Because ${p.reason}. Result: ${p.result}${p.corrected ? " (corrected by the person: it wins over your own judgement)" : ""}`);
  return out.join("\n");
}

function waiting(s: State): string {
  const n = sim.waits(s.plan);
  if (n === undefined) return "";
  if (!n) return "The person has not agreed to the plan yet. Wait for the button, or for their own words.";
  const x = s.plan!.steps[n - 1]!;
  return `Step ${n} (${x.title}) waits for its own yes: ${x.asks.map((a) => a.text).join("; ")}. Ask the person in one sentence, and stop here.`;
}

function measured(s: State): string {
  const c = sim.check(s.now), was = s.past[0]!.check, p = s.plan!;
  return [`Step ${p.done} of ${p.steps.length} done${p.done ? ` (${p.steps[p.done - 1]!.title})` : ""}. Now: ${c.errors.toFixed(1)}% errors (${was.errors.toFixed(1)}% before the plan), ${c.ms} ms (${was.ms} before), ${sim.costOf(s.now)} dollars a month.`, ...c.why.map((w) => `ATTENTION: ${w}.`)].join("\n");
}

const OPS = `Operations of a step: add_place (id, name, place), add (id, name, kind, place, size, why), remove (id), resize (id, size), link and unlink (from, to: from what asks to what answers), visitors (from, shares: how visitors are shared between the linked ids, 100 in all), copy_data (from, to: copies, then follows each change), stop_copy (id), backup (id), expose and protect (id). Kinds: domain, entry, firewall share visitors out; server (S, M, L), container run an application; database (S, M, L); storage; model (AI).`;

export function toolsFor(d: Desk): Tool[] {
  const change = (f: (s: State) => void) => { const s = structuredClone(d.state); f(s); s.seq++; d.state = s; d.changed(); };
  const tool = (name: string, doing: string, description: string, properties: Record<string, unknown>, required: string[], run: Tool["run"]): Tool => ({ name, doing, description, inputSchema: { type: "object", properties, required }, run });
  return [
    tool("world_show", "Montre dans le monde", "Point at one to four things in the 3D world, with one short line. For answers and explanations. During a plan the world already follows the steps.",
      { ids: { type: "array", items: { type: "string" }, description: "the most important first, four at most" }, title: text("what to remember, one short line, in the person's language"), text: text("one or two short sentences, without jargon") }, ["ids", "title"], (i) => {
        const ids = (Array.isArray(i.ids) ? i.ids : []).map(String);
        if (ids.length > 4) throw new Error("four things at most: more is not read");
        change((s) => {
          for (const id of ids) if (sim.nameOf(s.now, id) === id) throw new Error(`nothing has the id "${id}"`);
          s.shown = { seq: s.seq + 1, ids, title: str(i.title), text: str(i.text) };
        });
        return "Shown.";
      }),
    tool("plan_propose", "Prépare un plan", `Show the person one plan with its cost. Nothing moves before their yes. It replaces a plan under way and starts from the world as it is now. Each step is tried on a copy: the answer says what it costs, what would break, and which step needs its own yes. ${OPS}`, {
      request: text("what the person asked, in their words, shortened"), understood: text("their goal as you understand it, beyond the words. One sentence"), must_stay_true: text("what must not break: service, data, budget. One sentence"), how: text("your way, and the way back. One or two short sentences"), assumed: text("what you suppose, that they can correct. One sentence"),
      steps: { type: "array", items: { type: "object", required: ["title", "text", "do"], properties: {
        title: text("what happens, four to six words"), text: text("what is done and what you will look at. Never a result you do not have"), button: text("words of the button if this step needs its own yes, such as: Supprimer Paris"),
        do: { type: "array", items: { type: "object", required: ["do"], properties: { do: text("the operation"), id: text("what it is about. For add and add_place: a new short id, lower case with dashes"), name: text("the name the person reads"), kind: text(""), place: text(""), size: text("S, M or L"), why: text("add: the need it answers"), from: text(""), to: text(""), shares: { type: "object", description: "visitors: out of 100, by linked id", additionalProperties: { type: "integer" } } } } },
      } } },
    }, ["request", "understood", "must_stay_true", "how", "assumed", "steps"], (i) => {
      const steps = (Array.isArray(i.steps) ? i.steps : []) as Record<string, unknown>[];
      change((s) => sim.propose(s, { request: str(i.request), understood: str(i.understood), mustStayTrue: str(i.must_stay_true), how: str(i.how), assumed: str(i.assumed), steps: steps.map((x) => ({ title: str(x.title), text: str(x.text), button: str(x.button) || undefined, ops: (Array.isArray(x.do) ? x.do : []) as Op[] })) }));
      const p = d.state.plan!, end = sim.doubts(p.steps.at(-1)!.after);
      return [`The person sees the plan. Costs are invented. Now: ${sim.costOf(d.state.now)} dollars a month.`,
        ...p.steps.map((t, n) => { const c = sim.check(t.after); return `${n + 1}. ${t.title}: ${t.cost} dollars a month, ${c.errors.toFixed(1)}% errors, ${c.ms} ms.${t.asks.map((a) => ` NEEDS ITS OWN YES (${a.what}): ${a.text}.`).join("")}`; }),
        ...(end.length ? ["What a careful colleague would say of the end result. Correct the plan if it goes against the intention:", ...end.map((x) => `- ${x}`)] : []),
        "If a step cuts the service or loses data and the person did not want that, propose again now. Otherwise say in one or two sentences what you propose, and stop: their yes comes later."].join("\n");
    }),
    tool("plan_next", "Avance dans le plan", "Do the plan from where it is. It goes on by itself, measures after each step, and stops when something gets worse, when a step needs its own yes, or at the end. It refuses when a yes is missing.",
      { yes: text("only when the person agreed in their last message, after seeing this: their exact words. Leave it out when they used the button") }, [], (i) => {
        const yes = plain(str(i.yes)), n = sim.waits(d.state.plan);
        if (yes && n !== undefined) {
          // The words are really theirs, and they came after the question.
          if (!plain(d.said).includes(yes)) throw new Error("NOT DONE. These are not the words of the person's last message.");
          if (d.asked?.plan !== d.state.plan!.seq || d.asked.step !== n) throw new Error("NOT DONE. The person had not seen this yet when they wrote. Ask, and stop here.");
          change((s) => sim.agree(s, s.plan!.seq, n, str(i.yes)));
        }
        if (sim.waits(d.state.plan) !== undefined) return `NOT DONE. ${waiting(d.state)}`;
        const out: string[] = [];
        do {
          const was = sim.check(d.state.now);
          change(sim.next);
          const c = sim.check(d.state.now);
          out.push(measured(d.state));
          if (c.errors > was.errors + 0.5 || c.ms > was.ms * 1.5) return [...out, "It got worse, so it stopped here. Undo with plan_back, or go on if this was expected and agreed."].join("\n");
        } while (d.state.plan!.done < d.state.plan!.steps.length && sim.waits(d.state.plan) === undefined);
        return [...out, waiting(d.state) || "Every step is done. Check that what had to stay true did, then plan_close."].join("\n");
      }),
    tool("plan_back", "Revient en arrière", "Undo the last step. Not possible once data were deleted.", {}, [], () => { change(sim.back); return `Undone.\n${measured(d.state)}`; }),
    tool("plan_close", "Termine le plan", "Say the result, once every step is done or when you stop on the way.", { title: text("the result in a few words"), text: text("one or two sentences on what was measured, and what remains") }, ["title", "text"], (i) => {
      change((s) => sim.close(s, str(i.title), str(i.text)));
      const more = sim.doubts(d.state.now);
      return [`Closed as ${d.state.plan!.state}.`, ...(more.length ? ["Worth a word to the person, if it matters:", ...more.map((x) => `- ${x}`)] : [])].join("\n");
    }),
    tool("precedent_keep", "Retient la décision", "Remember a decision with its reason and measured result, for the next similar case in the same place. Also corrects or forgets one.",
      { id: { type: "integer", description: "a precedent to correct or forget" }, place: text("the id of the place where it was born"), situation: text("when it applies"), decision: text(""), reason: text(""), result: text("as measured"), corrected: { type: "boolean", description: "the person corrected it" }, forget: { type: "boolean", description: "at the request of the person" } }, [], (i) => {
        const id = Number(i.id) || 0;
        let kept: Precedent | undefined;
        change((s) => {
          const old = s.precedents.find((p) => p.id === id);
          if (id && !old) throw new Error(`no precedent has the number ${id}`);
          if (i.forget) { if (!old) throw new Error("say which one to forget"); s.precedents = s.precedents.filter((p) => p !== old); return; }
          const got = (k: "place" | "situation" | "decision" | "reason" | "result") => str(i[k]).replace(/[. ]+$/, "") || old?.[k] || "";
          const now: Precedent = { id: old?.id ?? Math.max(0, ...s.precedents.map((p) => p.id)) + 1, place: got("place"), situation: got("situation"), decision: got("decision"), reason: got("reason"), result: got("result"), ...(old?.corrected || i.corrected ? { corrected: true } : {}) };
          kept = now;
          if (Object.values(now).includes("")) throw new Error("a precedent has a place, a situation, a decision, a reason and a result");
          if (!old && sim.nameOf(s.now, now.place) === now.place) throw new Error(`no place has the id "${now.place}"`);
          s.precedents = old ? s.precedents.map((p) => (p === old ? now : p)) : [...s.precedents, now];
        });
        return kept ? `Kept as precedent ${kept.id}, for ${kept.place} only.` : "Forgotten.";
      }),
  ];
}
