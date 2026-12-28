// What waits for the person, and who did what. Each line opens what it is about.
import { ChevronRight, TriangleAlert, Undo2 } from "lucide-react";
import { useMemo, useState } from "react";
import { byWhom, titleOf } from "./Change";
import { call, type Schemas } from "./client";
import { useAll, useAttempt } from "./common";
import { Avatar, Badge, Button, Line, More } from "./ds";
import { ago, did, T } from "./text";

type Event = Schemas["Event"];
export const who = (e: Event) => e.agentName ?? (e.actor === "engine" ? "Infrarium" : e.actor === "human" ? T.youPlain : T.commandLine);

/** What one agent did in a row is one line, so that it can be undone at once. The newest is first. */
export function together(events: Event[]): Event[][] {
  const out: Event[][] = [];
  for (const e of events) {
    const last = out.at(-1), next = last?.at(-1);
    if (next?.agent && next.agent === e.agent && next.undo && next.undo === e.undo && Date.parse(next.time) - Date.parse(e.time) < 120_000) last!.push(e);
    else out.push([e]);
  }
  return out;
}

export function Changes({ onChange, suggested, onQuestion, onVisit, onSource, onAgent }: { onChange(id: string): void; /** Ids of what agents suggest */ suggested: string[]; onQuestion(id: string): void; onVisit(id: string): void; onSource(id: string): void; onAgent(id: string): void }) {
  const { atlas, agents, requests, world, events, changes } = useAll(), waiting = requests.filter((r) => !r.answeredAt), answered = requests.filter((r) => r.answeredAt), ids = [...new Set(suggested)];
  const done = useMemo(() => together(events.filter((e) => did(e) && !(e.type === "change.proposed" && changes.some((c) => c.id === e.target)))), [events, changes]), [open, setOpen] = useState<number>(), [undoing, setUndoing] = useState<number>(), { busy, attempt, said } = useAttempt();
  // The newest first: what was put in a place goes before the place.
  const undo = (l: Event[]) => { setUndoing(l[0]!.seq); void attempt(async () => { for (const e of l) await call("POST", `/activity/${e.seq}/undo`); }); };
  /** Nothing opens for what is gone since. */
  const way = (id?: string) => (!id ? undefined : changes.some((c) => c.id === id && !c.project) ? () => onChange(id) : atlas.has(id) ? () => onVisit(id) : world.sources.some((s) => s.id === id) ? () => onSource(id) : agents.some((a) => a.id === id) ? () => onAgent(id) : requests.some((r) => r.id === id && !r.answeredAt) ? () => onQuestion(id) : undefined);
  const one = (e: Event) => {
    const go = way(e.target), start = <Avatar name={who(e)} person={e.actor === "human"} />, text = [who(e), e.type.startsWith("agent.") && e.targetName !== who(e) && e.targetName, ago(e.time)].filter(Boolean).join(" · ");
    return go ? <Line start={start} title={did(e)} text={text} onClick={go} /> : <div className="line still">{start}<span className="grow"><b>{did(e)}</b><small>{text}</small></span></div>;
  };
  return (
    <main className="page">
      <div><h1 className="h-page">{T.changes}</h1><p className="muted">{T.changesText}</p></div>
      <section className="stack tight"><h2 className="h-section">{T.toDecide}</h2><div className="card rows">
        {waiting.map((r) => <Line key={r.id} start={<Avatar name={r.agent ?? T.commandLine} />} title={r.text} text={`${r.agent ?? T.commandLine} · ${ago(r.askedAt)}`} end={<Badge tone="warn" icon={TriangleAlert}>{T.toAnswer}</Badge>} onClick={() => onQuestion(r.id)} />)}
        {changes.map((c) => <Line key={c.id} start={<Avatar name={c.project ? "Infrarium" : byWhom(c)} person={c.actor === "human"} />} title={titleOf(c)} text={`${byWhom(c)} · ${ago(c.at)}`} end={<Badge tone={c.state === "ready" ? undefined : "warn"}>{c.state === "ready" ? T.toDecideOne : T.tooOld}</Badge>} onClick={() => onChange(c.id)} />)}
        {ids.map((id) => <Line key={id} start={<span className="mark"><TriangleAlert aria-hidden /></span>} title={T.addIt(atlas.name(id))} text={[T.suggestion, atlas.where(id)].filter(Boolean).join(" · ")} end={<Badge tone="warn" icon={TriangleAlert}>{T.toConfirm}</Badge>} onClick={() => onVisit(id)} />)}
        {!waiting.length && !ids.length && !changes.length && <p className="muted pad">{T.nothingToDecide}</p>}
      </div></section>
      <section className="stack tight"><h2 className="h-section">{T.finished}</h2><div className="card rows">
        {done.map((l) => {
          const e = l[0]!, many = l.length > 1;
          return <div key={e.seq}>
            <div className="did">{many ? <Line aria-expanded={open === e.seq} start={<Avatar name={who(e)} person={e.actor === "human"} />} title={T.nChanges(l.length)} text={`${who(e)} · ${ago(e.time)}`} end={<ChevronRight aria-hidden />} onClick={() => setOpen(open === e.seq ? undefined : e.seq)} /> : one(e)}
              {e.undo === "done" ? <Badge>{T.undone}</Badge> : e.undo && <Button size="sm" variant="ghost" icon={Undo2} busy={busy && undoing === e.seq} disabled={busy} onClick={() => undo(l)}>{many ? T.undoAll(l.length) : T.undo}</Button>}</div>
            {undoing === e.seq && said}
            {many && open === e.seq && <div className="inner">{l.map((x) => <div key={x.seq}>{one(x)}</div>)}</div>}
          </div>;
        })}
        {!done.length && <p className="muted pad">{T.nothingDone}</p>}
      </div></section>
      {answered.length > 0 && <More title={T.answeredBefore(answered.length)}><div className="stack" style={{ padding: "8px 0" }}>{answered.map((r) => <div key={r.id} className="card stack tight"><p><b>{r.agent ?? T.commandLine}</b> {r.text}</p><p className="muted">{T.youPlain} : {r.answer}</p></div>)}</div></More>}
    </main>
  );
}
