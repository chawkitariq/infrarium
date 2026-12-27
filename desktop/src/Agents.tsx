// The work of the agents: who does what, and what waits for the person. How they are connected is in the settings.
import { MessageCircle, Terminal, TriangleAlert } from "lucide-react";
import { useState } from "react";
import { together } from "./Changes";
import { call, type Schemas } from "./client";
import { programName, useAll, useAttempt, type Agent, type Kind } from "./common";
import { Avatar, Badge, Button, Field, Line, Panel } from "./ds";
import { ago, did, T } from "./text";

/** What an agent does at this moment, in its own words when it said it. */
export function useDoing() {
  const { talks, work } = useAll();
  return (a: Agent) => work.find((w) => w.agent === a.id)?.title ?? (talks[a.id]?.busy ? T.doing[talks[a.id]!.doing ?? ""] ?? T.thinking : undefined);
}

interface Ways { /** Opens what a line is about. */ onVisit(id: string): void; onQuestion(id: string): void }

/** What one agent waits for, then what it did last. It is the same for every agent, wherever one talks to it. */
export function WorkOf({ agent, most = 4, onVisit, onQuestion }: Ways & { agent: Agent; most?: number }) {
  const { atlas, requests, events, world } = useAll();
  const mine = events.filter((e) => e.agent === agent.id), asked = requests.filter((r) => !r.answeredAt && r.agent === agent.name);
  const unsure = [...world.places, ...world.things].filter((x) => x.suggested && mine.some((e) => e.type === "item.suggested" && e.target === x.id));
  const done = together(mine.filter((e) => did(e) && e.type !== "item.suggested" && e.type !== "human.asked")).slice(0, most);
  return <>
    {asked.map((r) => <Line key={r.id} title={r.text} text={ago(r.askedAt)} end={<Badge tone="warn" icon={TriangleAlert}>{T.toAnswer}</Badge>} onClick={() => onQuestion(r.id)} />)}
    {unsure.map((x) => <Line key={x.id} title={T.addIt(atlas.name(x.id))} text={atlas.where(x.id) || T.suggestion} end={<Badge tone="warn" icon={TriangleAlert}>{T.toConfirm}</Badge>} onClick={() => onVisit(x.id)} />)}
    {done.map((l) => {
      const e = l[0]!, title = l.length > 1 ? T.nChanges(l.length) : did(e), text = ago(e.time), end = e.undo === "done" && <Badge>{T.undone}</Badge>, at = l.map((x) => x.target).find((x) => x && atlas.has(x));
      return at ? <Line key={e.seq} title={title} text={text} end={end} onClick={() => onVisit(at)} /> : <div key={e.seq} className="line still"><span className="grow"><b>{title}</b><small>{text}</small></span>{end}</div>;
    })}
    {!asked.length && !unsure.length && !done.length && <p className="muted pad">{T.noWork}</p>}
  </>;
}

export function Agents({ onConnect, onAsk, onSettings, ...ways }: Ways & { onConnect(k: Kind): void; onAsk(id: string): void; onSettings(): void }) {
  const { agents, ai } = useAll(), doing = useDoing(), program = programName(ai);
  const inside = agents.filter((a) => a.ai), outside = agents.filter((a) => !a.ai);
  const part = (title: string, list: Agent[]) => list.length > 0 && (
    <section className="stack tight" aria-label={title}><h2 className="h-section">{title}</h2>{list.map((a) => { const now = doing(a); return (
      <div key={a.id} className="card rows">
        <div className="line still"><Avatar large name={a.name} busy={!!now} /><span className="grow"><b>{a.name}</b><small>{a.ai ? T.talkHere : T.talkThere(a.name)}</small></span>
          <Badge tone={now ? "agent" : undefined}>{now ?? (a.ai || a.seenAt ? T.waitsForAsk : T.notYet)}</Badge>
          {a.ai && <Button variant="agent" icon={MessageCircle} onClick={() => onAsk(a.id)}>{T.talkToIt}</Button>}</div>
        <WorkOf agent={a} {...ways} />
      </div>); })}</section>);
  return (
    <main className="page">
      <div><h1 className="h-page">{T.agents}</h1><p className="muted">{T.agentsText}</p></div>
      {part(T.inInfrarium, inside)}{part(T.itsProgram, outside)}
      {!agents.length && <section className="stack"><div><h2 className="h-section">{T.whereTalk}</h2><p className="muted">{T.whereTalkText}</p></div><div className="card rows">
        <Line start={<span className="mark agent"><MessageCircle aria-hidden /></span>} title={T.inInfrarium} text={T.insideShort} onClick={() => onConnect("ai")} />
        <Line start={<span className="mark agent"><Terminal aria-hidden /></span>} title={T.inProgram(program)} text={T.programShort} onClick={() => onConnect("program")} /></div></section>}
      {agents.length > 0 && !(inside.length && outside.length) && <p className="muted small">{inside.length ? T.alsoProgram(program) : T.alsoInside} <button type="button" className="link under" onClick={onSettings}>{T.openSettings}</button></p>}
    </main>
  );
}

/** What an agent asked, beside the elements it is about. */
export function QuestionPanel({ request, onSee, onClose }: { request: Schemas["Request"]; onSee(id: string): void; onClose(): void }) {
  const { atlas } = useAll(), [text, setText] = useState(""), { busy, attempt, said } = useAttempt(), who = request.agent ?? T.commandLine;
  return (
    <Panel title={T.asksYou(who)} sub={ago(request.askedAt)} start={<Avatar large name={who} />} onClose={onClose}
      footer={<form className="stack" style={{ gap: 8 }} onSubmit={(e) => { e.preventDefault(); void attempt(() => call("POST", `/requests/${request.id}/answer`, { text: text.trim() })).then((ok) => ok && onClose()); }}>
        <Field label={T.yourAnswer}>{(p) => <textarea {...p} className="input" autoFocus rows={3} maxLength={2000} value={text} onChange={(e) => setText(e.target.value)} />}</Field>
        <Button type="submit" variant="primary" full busy={busy} disabled={!text.trim()}>{T.answer}</Button></form>}>
      <p style={{ whiteSpace: "pre-wrap" }}>{request.text}</p>
      <Numbered ids={request.about.filter(atlas.has)} onSee={onSee} />
      <p className="muted small">{T.answerText}</p>{said}
    </Panel>
  );
}

/** The elements that carry a number in the world. */
export function Numbered({ ids, onSee }: { ids: string[]; onSee(id: string): void }) {
  const { atlas } = useAll();
  return <div className="numbered">{ids.map((id, i) => <Line key={id} start={<span className="ref">{i + 1}</span>} title={atlas.name(id)} text={atlas.where(id)} onClick={() => onSee(id)} />)}</div>;
}
