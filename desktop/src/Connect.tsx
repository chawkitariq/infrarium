// The AI and how it is connected: the program of the person over MCP, or a key of theirs.
import { Check, Info, Terminal, TriangleAlert } from "lucide-react";
import { useState } from "react";
import { call, type Schemas } from "./client";
import { PlaceField, programName, useAll, useAttempt, type Agent, type Kind } from "./common";
import { Avatar, Banner, Button, Choices, Dialog, Field, Input, More, toasts } from "./ds";
import { Activate, familyName, ModelPick } from "./OwnAI";
import { byStarting, overHTTP, TRIED, type HowTo as Text } from "./programs";
import { ago, T, time } from "./text";

export function AgentDialog({ id, onClose, onOther }: { id?: string; onClose(): void; /** Uses another AI, or one more. */ onOther(): void }) {
  const { agents } = useAll(), agent = agents.find((a) => a.id === id);
  return <Dialog open={!!agent} onClose={onClose} title={agent?.name ?? ""} text={agent && !agent.ai ? `${T.itsProgram}. ${agent.seenAt ? T.lastSeen(time(agent.seenAt)) : T.neverSeen}` : undefined}>{agent && <One key={agent.id} agent={agent} onGone={onClose} onOther={onOther} />}</Dialog>;
}

function One({ agent, onGone, onOther }: { agent: Agent; onGone(): void; onOther(): void }) {
  const { atlas } = useAll(), [asking, setAsking] = useState(false), { busy, attempt, said } = useAttempt(), path = `/agents/${agent.id}`, ai = agent.ai;
  if (asking) return <div className="stack loose"><p>{T.disconnectText(agent.name)}</p><div className="row"><Button variant="danger" busy={busy} onClick={() => attempt(() => call("DELETE", path).then(onGone))}>{T.disconnect}</Button><Button variant="ghost" onClick={() => setAsking(false)}>{T.cancel}</Button></div>{said}</div>;
  const places = <PlaceField label={T.maySee} empty={T.everything} value={agent.places.join(" ")} current={agent.places.map((p) => (atlas.has(p) ? atlas.name(p) : T.gone)).join(", ")} onChange={(p) => attempt(() => call("PATCH", path, { places: p ? [p] : [] } satisfies Schemas["AgentChange"]))} />;
  const back = <div><Button variant="ghost" size="sm" onClick={() => setAsking(true)}>{T.takeBack}</Button></div>;
  return (
    <div className="stack loose">
      {ai ? <>
        <Field label={T.model}>{(p) => <ModelPick agent={agent} id={p.id} />}</Field>
        <div><Button onClick={onOther}>{T.otherAIs}</Button></div>
        <More title={T.advanced}><div className="stack loose" style={{ padding: "8px 0" }}>{places}<Limit agent={agent} ai={ai} attempt={attempt} busy={busy} /><p className="muted small">{T.keyKept(ai.key)}</p></div></More>
      </> : <>{places}<More title={T.howToConnect}><HowTo agent={agent} /></More></>}
      {said}{back}
    </div>
  );
}

/** There is none until the person asks for one. */
function Limit({ agent, ai, attempt, busy }: { agent: Agent; ai: NonNullable<Agent["ai"]>; busy: boolean; attempt(f: () => Promise<unknown>): Promise<unknown> }) {
  const [tokens, setTokens] = useState(ai.monthlyTokens ? String(ai.monthlyTokens) : ""), wanted = Number(tokens);
  return (
    <form className="stack" onSubmit={(e) => { e.preventDefault(); void attempt(() => call("PATCH", `/agents/${agent.id}`, { monthlyTokens: wanted } satisfies Schemas["AgentChange"])); }}>
      <Field label={T.monthly} hint={T.usedOf(agent.usage?.tokens ?? 0, ai.monthlyTokens)}>{(p) => <Input {...p} type="number" min={1} value={tokens} placeholder={T.noLimit} onChange={(e) => setTokens(e.target.value)} />}</Field>
      {wanted !== (ai.monthlyTokens ?? 0) && <div><Button type="submit" busy={busy}>{T.save}</Button></div>}
    </form>
  );
}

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
      <Choices label={T.whichAI} value={id} onChange={setId} options={ai.families.map((f) => ({ value: f.id, label: familyName(f) }))} />
      {others.length > 0 && <Banner tone="warn" icon={TriangleAlert}>{T.losesAccess(others.map((a) => a.name).join(", "))}</Banner>}
      <Button type="submit" variant="primary" size="lg" full busy={busy} disabled={!id}>{others.length ? T.changeAndTake(others.length) : T.useThisAI}</Button>{said}
    </form>
  );
}

/** Links a program of the person, over MCP. It uses the AI chosen for all of Infrarium. */
function Link() {
  const { agents, ai } = useAll(), { busy, attempt, said } = useAttempt();
  const [program, setProgram] = useState<string>(), [name, setName] = useState(""), [place, setPlace] = useState(""), [made, setMade] = useState<{ id: string; key?: string }>();
  const agent = agents.find((a) => a.id === made?.id), family = ai.families.find((f) => f.id === ai.family), label = family?.programs.find((p) => p.id === program)?.name ?? name.trim();
  const again = () => { setMade(undefined); setProgram(undefined); setName(""); setPlace(""); };
  if (agent) return (
    <div className="stack loose" role="status">
      <HowTo agent={agent} made={made?.key} />
      {agent.seenAt ? <Banner tone="ok" icon={Check}>{T.itWorks(agent.name)}</Banner> : <div className="stack tight"><p>{T.thenAsk}</p><p className="quote">{T.firstQuestion}</p><p className="muted small">{T.notYet}</p></div>}
      <div><Button variant="ghost" onClick={again}>{T.another}</Button></div>
    </div>
  );
  if (!family) return <ChooseAI onDone={again} />;
  const programs = [...family.programs, { id: "other", name: family.id === "other" ? T.anyProgram : T.otherProgram }], only = programs.length === 1 ? "other" : undefined, which = program ?? only;
  return (
    <form className="stack loose" onSubmit={(e) => { e.preventDefault(); void attempt(async () => setMade(await call<Agent>("POST", "/agents", { name: label, program: which === "other" ? "" : which, places: place ? [place] : [] } satisfies Schemas["NewAgent"]))); }}>
      {!only && <Choices label={T.which} value={program} onChange={setProgram} options={programs.map((p) => ({ value: p.id, label: p.name, hint: p.id === "other" ? T.otherText : undefined }))} />}
      {which === "other" && <><Banner icon={Info}>{T.setItsAI(familyName(family))}</Banner><Field label={T.itsName}>{(p) => <Input {...p} value={name} maxLength={120} onChange={(e) => setName(e.target.value)} />}</Field></>}
      {which && <PlaceField label={T.maySee} empty={T.everything} value={place} onChange={setPlace} />}
      {which && <Button type="submit" variant="primary" size="lg" full busy={busy} disabled={!label}>{T.giveAccess}</Button>}
      <p className="muted small">{T.connectNote}</p>{said}
    </form>
  );
}

export function ConnectDialog({ kind, onClose }: { kind?: Kind; onClose(): void }) {
  const { ai } = useAll();
  return <Dialog open={!!kind} onClose={onClose} title={kind === "ai" ? T.connect : T.link(programName(ai))} text={kind === "ai" ? undefined : T.connectText}>
    {kind === "ai" ? <Activate onMade={(a) => { toasts.add({ title: T.aiReady(a.name) }); onClose(); }} /> : kind && <Link />}</Dialog>;
}

/** The AI of Infrarium: its name, its model, and one way to change them. */
export function AISettings({ onConnect, onAgent }: { onConnect(k: Kind): void; onAgent(id: string): void }) {
  const { agents } = useAll(), inside = agents.filter((a) => a.ai);
  return (
    <section className="stack" aria-label={T.aiSection}><h2 className="h-section">{T.aiSection}</h2><div className="card rows">
      {inside.map((a) => <div key={a.id} className="line still"><Avatar large name={a.name} /><span className="grow"><b>{a.name}</b><small>{a.ai!.model}</small></span><Button size="sm" aria-label={`${T.changeAI} ${a.name}`} onClick={() => onAgent(a.id)}>{T.changeAI}</Button></div>)}
      {!inside.length && <div className="line still"><span className="grow"><b>{T.noHelper}</b></span><Button size="sm" variant="primary" onClick={() => onConnect("ai")}>{T.connect}</Button></div>}
    </div></section>
  );
}

/** The programs of the person, linked over MCP. It is an option, so it is folded with the rest. */
export function Programs({ onConnect, onAgent }: { onConnect(k: Kind): void; onAgent(id: string): void }) {
  const { agents, ai, status } = useAll(), list = agents.filter((a) => !a.ai);
  return (
    <section className="stack" aria-label={T.optional}><h2 className="h-section">{T.optional}</h2><div className="card rows">
      <div className="line still"><span className="mark agent"><Terminal aria-hidden /></span><span className="grow"><b>{T.inProgram(programName(ai))}</b><small>{T.programWay}</small></span><Button size="sm" onClick={() => onConnect("program")}>{list.length ? T.another : T.linkIt}</Button></div>
      {list.map((a) => <div key={a.id} className="line still nested"><Avatar name={a.name} /><span className="grow"><b>{a.name}</b><small>{a.seenAt ? T.lastSeen(ago(a.seenAt)).replace(/\.$/, "") : T.notYet}</small></span><Button size="sm" variant="ghost" aria-label={`${T.manage} ${a.name}`} onClick={() => onAgent(a.id)}>{T.manage}</Button></div>)}
    </div>{status && !status.protected && <p className="muted small">{T.simpleText}</p>}</section>
  );
}
