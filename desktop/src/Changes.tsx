// What waits for the person, and who did what. Each line opens what it is about.
import { TriangleAlert } from "lucide-react";
import { useMemo } from "react";
import type { Schemas } from "./client";
import { useAll } from "./common";
import { Avatar, Badge, Line, More } from "./ds";
import { ago, did, T } from "./text";

type Event = Schemas["Event"];
export const who = (e: Event) => e.agentName ?? (e.actor === "engine" ? "Infrarium" : T.youPlain);

export function Changes({ events, suggested, onQuestion, onVisit, onSource, onAgent }: { events: Event[]; /** Ids of what agents suggest */ suggested: string[]; onQuestion(id: string): void; onVisit(id: string): void; onSource(id: string): void; onAgent(id: string): void }) {
  const { atlas, agents, requests, world } = useAll(), waiting = requests.filter((r) => !r.answeredAt), answered = requests.filter((r) => r.answeredAt), ids = [...new Set(suggested)];
  const done = useMemo(() => events.filter(did), [events]);
  /** Nothing opens for what is gone since. */
  const way = (id?: string) => (!id ? undefined : atlas.has(id) ? () => onVisit(id) : world.sources.some((s) => s.id === id) ? () => onSource(id) : agents.some((a) => a.id === id) ? () => onAgent(id) : requests.some((r) => r.id === id && !r.answeredAt) ? () => onQuestion(id) : undefined);
  return (
    <main className="page">
      <div><h1 className="h-page">{T.changes}</h1><p className="muted">{T.changesText}</p></div>
      <section className="stack tight"><h2 className="h-section">{T.toDecide}</h2><div className="card rows">
        {waiting.map((r) => <Line key={r.id} start={<Avatar name={r.agent ?? T.commandLine} />} title={r.text} text={`${r.agent ?? T.commandLine} · ${ago(r.askedAt)}`} end={<Badge tone="warn" icon={TriangleAlert}>{T.toAnswer}</Badge>} onClick={() => onQuestion(r.id)} />)}
        {ids.map((id) => <Line key={id} start={<span className="mark"><TriangleAlert aria-hidden /></span>} title={T.addIt(atlas.name(id))} text={[T.suggestion, atlas.where(id)].filter(Boolean).join(" · ")} end={<Badge tone="warn" icon={TriangleAlert}>{T.toConfirm}</Badge>} onClick={() => onVisit(id)} />)}
        {!waiting.length && !ids.length && <p className="muted pad">{T.nothingToDecide}</p>}
      </div></section>
      <section className="stack tight"><h2 className="h-section">{T.finished}</h2><div className="card rows">
        {done.map((e) => {
          const go = way(e.target), start = <Avatar name={who(e)} person={e.actor === "human"} />, title = did(e), text = [who(e), e.type.startsWith("agent.") && e.targetName, ago(e.time)].filter(Boolean).join(" · ");
          return go ? <Line key={e.seq} start={start} title={title} text={text} onClick={go} /> : <div key={e.seq} className="line still">{start}<span className="grow"><b>{title}</b><small>{text}</small></span></div>;
        })}
        {!done.length && <p className="muted pad">{T.nothingDone}</p>}
      </div></section>
      {answered.length > 0 && <More title={T.answeredBefore(answered.length)}><div className="stack" style={{ padding: "8px 0" }}>{answered.map((r) => <div key={r.id} className="card stack tight"><p><b>{r.agent ?? T.commandLine}</b> {r.text}</p><p className="muted">{T.youPlain} : {r.answer}</p></div>)}</div></More>}
    </main>
  );
}
