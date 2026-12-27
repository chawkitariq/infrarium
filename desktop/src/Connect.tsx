// The AI and how it is connected: the program of the person over MCP, or a key of theirs.
import { Check, Info, MessageCircle, Terminal, TriangleAlert, type LucideIcon } from "lucide-react";
import { useState } from "react";
import { aiName } from "./ais";
import { call, type Schemas } from "./client";
import { PlaceField, programName, useAll, useAttempt, type Agent, type Kind } from "./common";
import { Avatar, Badge, Banner, Button, Choices, Dialog, Field, Input, More, Segmented } from "./ds";
import { OwnAI } from "./OwnAI";
import { byStarting, overHTTP, TRIED, type HowTo as Text } from "./programs";
import { ago, T, time } from "./text";

export function AgentDialog({ id, onClose }: { id?: string; onClose(): void }) {
  const { agents } = useAll(), agent = agents.find((a) => a.id === id);
  return <Dialog open={!!agent} onClose={onClose} title={agent?.name ?? ""} text={agent && `${agent.ai ? T.inInfrarium : T.itsProgram}. ${agent.seenAt ? T.lastSeen(time(agent.seenAt)) : agent.ai ? T.neverAskedAgent : T.neverSeen}`}>{agent && <One key={agent.id} agent={agent} onGone={onClose} />}</Dialog>;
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
export function Connect({ only: fixed }: { /** Where one talks to it, when that is already chosen. */ only?: Kind }) {
  const { agents, ai, reload } = useAll(), { busy, attempt, said } = useAttempt();
  const [choosing, setChoosing] = useState(false), [way, setWay] = useState<Kind>(fixed ?? "program"), [program, setProgram] = useState<string>(), [name, setName] = useState(""), [place, setPlace] = useState(""), [made, setMade] = useState<{ id: string; key?: string }>();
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
      {!fixed && <><div className="card row"><span className="grow"><small className="muted">{T.whichAI}</small><br /><b>{familyName(family)}</b></span><Button size="sm" onClick={() => setChoosing(true)}>{T.changeAI}</Button></div>
      <Segmented full label={T.howConnect} value={way} onChange={(w: typeof way) => setWay(w)} options={[{ value: "program", label: T.way.program! }, { value: "ai", label: T.way.ai! }]} /></>}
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

export function ConnectDialog({ kind, onClose }: { kind?: Kind; onClose(): void }) {
  const { ai } = useAll(), family = ai.families.find((f) => f.id === ai.family);
  return <Dialog open={!!kind} onClose={onClose} title={kind === "ai" ? T.addInside : T.link(programName(ai))} text={[family && `${familyName(family)}.`, kind === "ai" ? T.insideText : T.connectText].filter(Boolean).join(" ")}>{kind && <Connect key={kind} only={kind} />}</Dialog>;
}

/** Everything about the AI and its connections, in the settings and nowhere else. */
export function AISettings({ onConnect, onAgent }: { onConnect(k: Kind): void; onAgent(id: string): void }) {
  const { atlas, agents, ai, status } = useAll(), [changing, setChanging] = useState(false), family = ai.families.find((f) => f.id === ai.family);
  const sees = (a: Agent) => (a.places.length ? T.sees(a.places.map((p) => (atlas.has(p) ? atlas.name(p) : T.gone)).join(", ")) : T.seesAll);
  const way = (kind: Kind, icon: LucideIcon, name: string, text: string, add: string) => {
    const I = icon, list = agents.filter((a) => !!a.ai === (kind === "ai"));
    return <>
      <div className="line still"><span className="mark agent"><I aria-hidden /></span><span className="grow"><b>{name}</b><small>{text}</small></span><Button size="sm" variant={list.length ? "ghost" : "secondary"} onClick={() => onConnect(kind)}>{list.length ? T.another : add}</Button></div>
      {list.map((a) => <div key={a.id} className="line still nested"><Avatar name={a.name} /><span className="grow"><b>{a.name}</b><small>{[a.ai?.model, a.seenAt && T.lastSeen(ago(a.seenAt)).replace(/\.$/, ""), sees(a).replace(/\.$/, "")].filter(Boolean).join(" · ")}</small></span>
        {a.seenAt ? <Badge tone="ok" icon={Check}>{a.ai ? T.ready : T.isConnected}</Badge> : <Badge>{a.ai ? T.notTried : T.notYet}</Badge>}<Button size="sm" variant="ghost" aria-label={`${T.manage} ${a.name}`} onClick={() => onAgent(a.id)}>{T.manage}</Button></div>)}
    </>;
  };
  return (
    <section className="stack" aria-label={T.aiSection}><h2 className="h-section">{T.aiSection}</h2><div className="card rows">
      <div className="line still"><Avatar large name={family ? familyName(family) : "?"} /><span className="grow"><b>{family ? familyName(family) : T.whichAgent}</b><small>{T.sameAI}</small></span><Button size="sm" variant={family ? "ghost" : "secondary"} onClick={() => setChanging(true)}>{family ? T.changeAI : T.choosePlease}</Button></div>
      {way("ai", MessageCircle, T.inInfrarium, T.insideWay, T.addKey)}{way("program", Terminal, T.inProgram(programName(ai)), T.programWay, T.linkIt)}
    </div>
      <p className="muted small">{T.onlyRead}{status && !status.protected && ` ${T.simpleText}`}</p>
      <Dialog open={changing} onClose={() => setChanging(false)} title={T.whichAgent} text={T.oneAI}>{changing && <ChooseAI onDone={() => setChanging(false)} />}</Dialog></section>
  );
}
