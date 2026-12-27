import { Check, Info, Plus, TriangleAlert } from "lucide-react";
import { useEffect, useState } from "react";
import { aiName } from "./ais";
import { call, type Schemas } from "./client";
import { PlaceField, useAll, useAttempt, type Agent } from "./common";
import { Avatar, Badge, Banner, Button, Choices, Dialog, Empty, Field, Input, Line, More, Panel, Segmented } from "./ds";
import { Bot } from "lucide-react";
import { OwnAI } from "./OwnAI";
import { byStarting, overHTTP, TRIED, type HowTo as Text } from "./programs";
import { ago, T, time } from "./text";

export function Agents({ onConnect, onAgent, onQuestion }: { onConnect(): void; onAgent(id: string): void; onQuestion(id: string): void }) {
  const { atlas, agents, ai, requests, status, talks } = useAll(), [changing, setChanging] = useState(false), family = ai.families.find((f) => f.id === ai.family);
  const waiting = requests.filter((r) => !r.answeredAt), answered = requests.filter((r) => r.answeredAt);
  const sees = (a: Agent) => (a.places.length ? T.sees(a.places.map((p) => (atlas.has(p) ? atlas.name(p) : T.gone)).join(", ")) : T.seesAll);
  return (
    <main className="page">
      <div className="row wrap"><div className="grow"><h1 className="h-page">{T.agents}</h1><p className="muted">{T.agentsText}</p></div>{agents.length > 0 && <Button variant="primary" icon={Plus} onClick={onConnect}>{T.connect}</Button>}</div>
      {waiting.length > 0 && <section className="stack tight"><h2 className="h-section">{T.waiting(waiting.length)}</h2><div className="card rows">{waiting.map((r) => <Line key={r.id} start={<Avatar name={r.agent ?? T.commandLine} />} title={r.text} text={`${r.agent ?? T.commandLine} · ${ago(r.askedAt)}`} end={<Badge tone="warn" icon={TriangleAlert}>{T.toAnswer}</Badge>} onClick={() => onQuestion(r.id)} />)}</div></section>}
      {family && <section className="card row wrap"><span className="grow"><b>{T.theAI(familyName(family))}</b><br /><small className="muted">{T.oneAI}</small></span><Button size="sm" onClick={() => setChanging(true)}>{T.changeAI}</Button></section>}
      <Dialog open={changing} onClose={() => setChanging(false)} title={T.changeAI} text={T.oneAI}>{changing && <ChooseAI onDone={() => setChanging(false)} />}</Dialog>
      {agents.length ? (
        <section className="stack"><div className="card rows">{agents.map((a) => <Line key={a.id} start={<Avatar large name={a.name} busy={talks[a.id]?.busy || undefined} />} title={a.name} text={`${a.ai ? `${aiName(a.ai.address, ai.families)} · ${a.ai.model}` : T.byProgram} · ${sees(a)}`}
          end={<span style={{ textAlign: "right" }}>{a.seenAt ? <Badge tone="ok" icon={Check}>{a.ai ? T.ready : T.isConnected}</Badge> : <Badge>{a.ai ? T.notTried : T.notYet}</Badge>}{a.seenAt && <small>{T.lastSeen(ago(a.seenAt))}</small>}</span>} onClick={() => onAgent(a.id)} />)}</div>
          <Banner icon={Info}>{T.onlyRead}{status && !status.protected && ` ${T.simpleText}`}</Banner></section>
      ) : <div className="card"><Empty icon={Bot} title={T.noAgent} text={T.noAgentText} action={<Button variant="primary" icon={Plus} onClick={onConnect}>{T.connect}</Button>} /></div>}
      {answered.length > 0 && <More title={T.answeredBefore(answered.length)}><div className="stack" style={{ padding: "8px 0" }}>{answered.map((r) => <div key={r.id} className="card stack tight"><p><b>{r.agent ?? T.commandLine}</b> {r.text}</p><p className="muted">{T.youPlain} : {r.answer}</p></div>)}</div></More>}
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

export function AgentDialog({ id, onClose }: { id?: string; onClose(): void }) {
  const { agents } = useAll(), agent = agents.find((a) => a.id === id);
  return <Dialog open={!!agent} onClose={onClose} title={agent?.name ?? ""} text={agent && (agent.seenAt ? T.lastSeen(time(agent.seenAt)) : agent.ai ? T.neverAskedAgent : T.neverSeen)}>{agent && <One key={agent.id} agent={agent} onGone={onClose} />}</Dialog>;
}

function One({ agent, onGone }: { agent: Agent; onGone(): void }) {
  const { atlas } = useAll(), [asking, setAsking] = useState(false), { busy, attempt, said } = useAttempt(), path = `/agents/${agent.id}`;
  if (asking) return <div className="stack loose"><p>{T.disconnectText(agent.name)}</p><div className="row"><Button variant="danger" busy={busy} onClick={() => attempt(() => call("DELETE", path).then(onGone))}>{T.disconnect}</Button><Button variant="ghost" onClick={() => setAsking(false)}>{T.cancel}</Button></div>{said}</div>;
  return (
    <div className="stack loose">
      <PlaceField label={T.maySee} empty={T.everything} value={agent.places.join(" ")} current={agent.places.map((p) => (atlas.has(p) ? atlas.name(p) : T.gone)).join(", ")} onChange={(p) => attempt(() => call("PATCH", path, { places: p ? [p] : [] } satisfies Schemas["AgentChange"]))} />
      {agent.ai ? <Brain agent={agent} ai={agent.ai} attempt={attempt} busy={busy} /> : <More title={T.howToConnect}><HowTo agent={agent} /></More>}
      {said}
      <div><Button variant="ghost" size="sm" onClick={() => setAsking(true)}>{T.takeBack}</Button></div>
    </div>
  );
}

/** The AI of a built-in agent. Its address is fixed, because its key was given for that address. */
function Brain({ agent, ai, attempt, busy }: { agent: Agent; ai: NonNullable<Agent["ai"]>; busy: boolean; attempt(f: () => Promise<unknown>): Promise<unknown> }) {
  const { ai: all } = useAll(), [model, setModel] = useState(ai.model), [tokens, setTokens] = useState(String(ai.monthlyTokens));
  const change: Schemas["AgentChange"] = { model: model.trim(), monthlyTokens: Number(tokens) };
  return (
    <form className="stack loose" onSubmit={(e) => { e.preventDefault(); void attempt(() => call("PATCH", `/agents/${agent.id}`, change)); }}>
      <p>{T.usesAI(aiName(ai.address, all.families))} {T.used(agent.usage?.tokens ?? 0, ai.monthlyTokens)} <span className="muted">{T.keyKept(ai.key)}</span></p>
      <Field label={T.model}>{(p) => <Input {...p} value={model} onChange={(e) => setModel(e.target.value)} />}</Field>
      <Field label={T.monthly}>{(p) => <Input {...p} type="number" min={1000} step={1000} value={tokens} onChange={(e) => setTokens(e.target.value)} />}</Field>
      {(change.model !== ai.model || change.monthlyTokens !== ai.monthlyTokens) && <Button type="submit" variant="primary" busy={busy} disabled={!change.model || !(Number(tokens) >= 1000)}>{T.save}</Button>}
    </form>
  );
}

const familyName = (f: Schemas["AIFamily"]) => (f.id === "other" ? T.otherAI : f.name);

function Snippet({ how, name }: { how: Text; name?: string }) {
  const [copied, setCopied] = useState(false);
  return <div className="stack">
    <p className="h-section">{how.command ? T.runThis(name ?? "") : how.file ? T.addToFile(how.file) : T.pasteThis}</p>
    <pre className="code box" aria-label={how.command ? T.command : T.configuration} role="group" tabIndex={0}>{how.text}</pre>
    <Button onClick={() => void navigator.clipboard.writeText(how.text).then(() => setCopied(true), () => undefined)}>{copied ? T.copied : T.copy}</Button>
  </div>;
}

/** An address and a key first. The key is only in memory: it is shown once, then a new one is made. */
function HowTo({ agent, made }: { agent: Agent; made?: string }) {
  const { ai } = useAll(), [fresh, setFresh] = useState<string>(), { busy, attempt, said } = useAttempt(), key = fresh ?? made;
  const name = ai.families.flatMap((f) => f.programs).find((p) => p.id === agent.program)?.name;
  const note = (tried: string[]) => name && <p className="muted small">{T.programNote[agent.program]} {tried.includes(agent.program) ? T.testedLinux : T.untested}</p>;
  const start = <><Snippet how={byStarting(agent)} name={name} />{note(TRIED.start)}</>;
  if (!agent.url) return <div className="stack loose"><Banner tone="warn" icon={TriangleAlert}>{T.noHTTP}</Banner>{start}</div>;
  return (
    <div className="stack">
      {key ? <><Snippet key={key} how={overHTTP(agent, key)} name={name} />{note(TRIED.http)}<p className="muted small">{T.keyOnce}</p></>
        : <><p className="muted">{T.newKeyText}</p><div><Button busy={busy} onClick={() => attempt(async () => setFresh((await call<Agent>("POST", `/agents/${agent.id}/key`)).key))}>{T.newKey}</Button></div></>}
      {said}
      <More title={T.withoutHTTP}><div className="stack" style={{ padding: "8px 0" }}><p className="muted">{T.withoutHTTPText}</p>{start}</div></More>
    </div>
  );
}

/** One AI for all of Infrarium. Every family is offered the same way, and none is chosen for the person. */
function ChooseAI({ onDone }: { onDone(): void }) {
  const { agents, ai } = useAll(), { busy, attempt, said } = useAttempt(), [id, setId] = useState(ai.family);
  const others = id === undefined || id === ai.family ? [] : agents.filter((a) => a.family !== id && (a.family ?? ai.family));
  return (
    <form className="stack loose" onSubmit={(e) => { e.preventDefault(); void attempt(async () => {
      for (const a of others) await call("DELETE", `/agents/${a.id}`);
      await call("PUT", "/ai", { family: id! } satisfies Schemas["NewAIChoice"]);
    }).then((ok) => ok && onDone()); }}>
      <Choices label={T.whichAI} value={id} onChange={setId} options={ai.families.map((f) => ({ value: f.id, label: familyName(f), hint: f.programs.map((p) => p.name).join(", ") || undefined }))} />
      {others.length > 0 && <Banner tone="warn" icon={TriangleAlert}>{T.losesAccess(others.map((a) => a.name).join(", "))}</Banner>}
      <Button type="submit" variant="primary" size="lg" full busy={busy} disabled={!id}>{others.length ? T.changeAndTake(others.length) : T.useThisAI}</Button>{said}
    </form>
  );
}

/** The AI first, once for everything. Then its own program, or a key of the person. */
export function Connect() {
  const { agents, ai, reload } = useAll(), { busy, attempt, said } = useAttempt();
  const [choosing, setChoosing] = useState(false), [way, setWay] = useState<"program" | "ai">("program"), [program, setProgram] = useState<string>(), [name, setName] = useState(""), [place, setPlace] = useState(""), [made, setMade] = useState<{ id: string; key?: string }>();
  const agent = agents.find((a) => a.id === made?.id), family = ai.families.find((f) => f.id === ai.family), label = family?.programs.find((p) => p.id === program)?.name ?? name.trim();
  const again = () => { setMade(undefined); setProgram(undefined); setName(""); setPlace(""); };
  if (agent) return (
    <div className="stack loose" role="status">
      {agent.ai ? <Banner tone="ok" icon={Check}>{T.aiReady(agent.name)}</Banner> : <>
        <HowTo agent={agent} made={made?.key} />
        {agent.seenAt ? <Banner tone="ok" icon={Check}>{T.itWorks(agent.name)}</Banner> : <div className="stack tight"><p>{T.thenAsk}</p><p className="quote">{T.firstQuestion}</p><p className="muted small">{T.notYet}</p></div>}</>}
      <div><Button variant="ghost" onClick={again}>{T.another}</Button></div>
    </div>
  );
  if (!family || choosing) return <ChooseAI onDone={() => { again(); setChoosing(false); }} />;
  const programs = [...family.programs, { id: "other", name: family.id === "other" ? T.anyProgram : T.otherProgram }], only = programs.length === 1 ? "other" : undefined, which = program ?? only;
  return (
    <div className="stack loose">
      <div className="card row"><span className="grow"><small className="muted">{T.whichAI}</small><br /><b>{familyName(family)}</b></span><Button size="sm" onClick={() => setChoosing(true)}>{T.changeAI}</Button></div>
      <Segmented full label={T.howConnect} value={way} onChange={(w: typeof way) => setWay(w)} options={[{ value: "program", label: T.way.program! }, { value: "ai", label: T.way.ai! }]} />
      <p className="muted">{T.wayText[way]}</p>
      {way === "ai" ? <OwnAI key={family.id} family={family} onMade={async (id) => { await reload(); setMade({ id }); }} /> : (
        <form className="stack loose" onSubmit={(e) => { e.preventDefault(); void attempt(async () => setMade(await call<Agent>("POST", "/agents", { name: label, program: which === "other" ? "" : which, places: place ? [place] : [] } satisfies Schemas["NewAgent"]))); }}>
          {!only && <Choices label={T.which} value={program} onChange={setProgram} options={programs.map((p) => ({ value: p.id, label: p.name, hint: p.id === "other" ? T.otherText : undefined }))} />}
          {which === "other" && <><Banner icon={Info}>{T.setItsAI(familyName(family))}</Banner><Field label={T.itsName}>{(p) => <Input {...p} value={name} maxLength={120} onChange={(e) => setName(e.target.value)} />}</Field></>}
          {which && <PlaceField label={T.maySee} empty={T.everything} value={place} onChange={setPlace} />}
          {which && <Button type="submit" variant="primary" size="lg" full busy={busy} disabled={!label}>{T.giveAccess}</Button>}
          <p className="muted small">{T.connectNote}</p>{said}
        </form>)}
    </div>
  );
}

export function ConnectDialog({ open, onClose }: { open: boolean; onClose(): void }) {
  const [n, setN] = useState(0);
  useEffect(() => { if (open) setN((x) => x + 1); }, [open]);
  return <Dialog open={open} onClose={onClose} title={T.connect} text={T.connectText}><Connect key={n} /></Dialog>;
}
