// One change: who asked for it, what it does to the rest, what it costs. The world beside it shows the same.
import { MessageCircle, TriangleAlert } from "lucide-react";
import { useEffect, useState } from "react";
import { call, type Schemas } from "./client";
import { Problem, useAll, useAttempt } from "./common";
import { difference } from "./costs";
import { Avatar, Banner, Button, Facts, Figures, Line, More, Panel, Steps } from "./ds";
import type { Preview, Simulation } from "./simulation";
import { INTERNET } from "./nest";
import { placeName } from "./regions";
import { ago, T } from "./text";
import { word } from "./words";

export const byWhom = (c: Schemas["Change"]) => (c.project ? T.itsCode : c.actor === "human" ? T.youPlain : c.agentName ?? T.commandLine);
export const titleOf = (c: Schemas["Change"]) => (c.project ? T.codeWould(c.title) : c.title);

/** Worked out again each time the world changes, so that it is never older than what it is about. */
export function usePreview(id?: string) {
  const { world, changes, example } = useAll(), [got, setGot] = useState<Preview>(), [problem, setProblem] = useState<string>();
  useEffect(() => {
    if (!id || example) return;
    let here = true;
    void call<Preview>("GET", `/changes/${id}`).then((p) => { if (here) { setGot(p); setProblem(undefined); } }, (e: Error) => here && setProblem(e.message));
    return () => void (here = false);
  }, [id, world, changes, example]);
  return { preview: got?.change.id === id ? got : undefined, problem: id ? problem : undefined };
}

/** The four things to know before a decision. */
export function figures(p: Preview): [string, string][] {
  return [
    [T.cost, difference(p)],
    [T.accessShort, p.opens.length ? T.newOpenings(p.opens.length) : p.accessUnclear ? T.toCheck : T.nothingOpened],
    [T.itsData, p.lost.length ? T.dataLost(p.lost.length) : p.dataUnclear ? T.toCheck : T.dataKept],
    [T.wayBack, p.lost.length ? T.notData : p.dataUnclear ? T.toCheck : T.noLoss],
  ];
}

/** The steps that are read at once, and numbered in the world. */
export const FEW = 4;

export function ChangePanel({ sim, onSee, onAsk, onGone, onClose, list }: { sim: Simulation; /** The world is not drawn, so the panel says how sure it is. */ list: boolean; onSee(id: string): void; onAsk(): void; onGone(): void; onClose(): void }) {
  const { example } = useAll(), { busy, attempt, said } = useAttempt(), p = sim.preview, c = p.change, { atlas, steps } = sim;
  const place = (id: string) => p.world.places.find((x) => x.id === id), thing = (id: string) => p.world.things.find((t) => t.id === id), linkOf = (id: string) => p.world.links.find((l) => l.id === id);
  const name = (id: string): string => { const l = linkOf(id); return l ? `${name(l.from)} → ${name(l.to)}` : id === INTERNET ? "Internet" : atlas.called.get(id) ?? thing(id)?.name ?? atlas.spot(id)?.name ?? (place(id) && placeName(place(id)!)) ?? id; };
  /** What is different, such as "Size: t3.small, then t3.large". */
  const detail = (e: Preview["effects"][number]) => {
    const t = thing(e.id), was = t?.was ?? [], l = linkOf(e.id);
    if (l) return [T.linkKind[l.kind], l.label].filter(Boolean).join(" · ");
    if (e.does === "create") return t && [word(t.label), ...t.facts.filter((f) => f.name === "Size").map((f) => f.value)].join(" · ");
    return was.slice(0, 2).map((f) => T.becomes(word(f.name), word(f.value || "—"), word(t!.facts.find((x) => x.name === f.name)?.value ?? "—"))).join(". ") || (t && word(t.label));
  };
  const step = (e: Preview["effects"][number]) => ({ id: e.id, title: T.does[e.does]!(name(e.id)), text: detail(e) || undefined, state: "todo" as const, onSelect: () => onSee(sim.at(e.id)) });
  // Those that feel the same thing for the same reason are told together.
  const told: { ids: string[]; sure: string; text: string }[] = [];
  for (const h of p.hits) {
    const text = T.hit[h.what]!(h.about ? name(h.about) : ""), same = told.find((x) => x.text === text);
    if (same) same.ids.push(h.id); else told.push({ ids: [h.id], sure: "≈ ", text });
  }
  for (const f of p.findings) told.push({ ids: [f.id], sure: "", text: T.finding[f.what]!(f.about ? name(f.about) : "") });
  const line = (x: (typeof told)[number]) => <Line key={x.ids[0]! + x.text} start={<span className="mark"><TriangleAlert aria-hidden /></span>} title={`${x.sure}${x.ids.slice(0, 2).map(name).join(", ")}${x.ids.length > 2 ? ` ${T.andMore(x.ids.length - 2)}` : ""}`} text={x.text} onClick={() => onSee(x.ids[0]!)} />;
  const by = byWhom(c), open = c.state === "ready";
  return (
    <Panel title={titleOf(c)} sub={<span className="row"><Avatar name={c.project ? "Infrarium" : by} person={c.actor === "human"} />{by} · {ago(c.at)}</span>} onClose={onClose}
      footer={example ? undefined : <><p className="muted small">{T.notYetReal}</p><Button variant="primary" full icon={MessageCircle} onClick={onAsk}>{T.askOther}</Button>
        {!c.project && <Button variant="ghost" full busy={busy} onClick={() => attempt(() => call("DELETE", `/changes/${c.id}`)).then((ok) => ok && onGone())}>{T.refuse}</Button>}</>}>
      {said}
      {!open && <Banner tone="warn" icon={TriangleAlert}>{T.outdated}</Banner>}
      {(c.why || c.project) && <p>{c.why ?? T.codeWhy}</p>}
      {list && <p><b>{T.sureOf[sim.sure]}</b></p>}
      {told.length > 0 && <div>{told.slice(0, 3).map(line)}{told.length > 3 && <More title={T.nMore(told.length - 3)}>{told.slice(3).map(line)}</More>}</div>}
      {steps.length > 0 && <div className="stack"><h3 className="h-section">{T.whatHappens}</h3><Steps steps={steps.slice(0, FEW).map(step)} />
        {steps.length > FEW && <More title={T.nMore(steps.length - FEW)}><ul className="plain">{steps.slice(FEW).map((e) => <li key={e.id}><button type="button" className="link" onClick={() => onSee(sim.at(e.id))}>{T.does[e.does]!(name(e.id))}</button></li>)}</ul></More>}</div>}
      {open && <Figures rows={figures(p)} />}
    </Panel>
  );
}

/** A change that cannot be shown can still be refused. */
export function BrokenChange({ id, problem, onGone, onClose }: { id: string; problem: string; onGone(): void; onClose(): void }) {
  const { busy, attempt, said } = useAttempt();
  return <Panel title={T.simulation} onClose={onClose} footer={id.startsWith("prj_") ? undefined : <Button variant="ghost" full busy={busy} onClick={() => attempt(() => call("DELETE", `/changes/${id}`)).then((ok) => ok && onGone())}>{T.refuse}</Button>}>{said}<Problem>{problem}</Problem></Panel>;
}

/** The same change inside a conversation. */
export function ChangeCard({ change, onLook }: { change: Schemas["Change"]; onLook(): void }) {
  const { preview } = usePreview(change.id);
  return <div className="card stack" role="group" aria-label={titleOf(change)}><p><b>{titleOf(change)}</b><br /><span className="muted small">{change.state === "ready" ? T.nothingDoneYet : T.outdated}</span></p>
    {preview && <Facts rows={figures(preview).slice(0, 3)} />}<Button variant="primary" full onClick={onLook}>{T.seeDecide}</Button></div>;
}
