import { useState } from "react";
import { call, type Schemas } from "./client";
import type { Tree } from "./nest";
import { PlacePicker } from "./Place";
import { commandFor, PROGRAMS } from "./programs";
import { T, time } from "./text";

type Agent = Schemas["Agent"];

/** Runs one request and says how it went. */
function useWork(reload: () => Promise<void>) {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string>();
  const work = async (f: () => Promise<unknown>) => {
    setBusy(true);
    setProblem(undefined);
    try {
      await f();
    } catch (e) {
      setProblem((e as Error).message);
    }
    await reload();
    setBusy(false);
  };
  return { busy, work, said: problem && <p role="alert" className="alert">{problem}</p> };
}

const seesText = (tree: Tree, a: Agent) => (a.places.length ? T.sees(a.places.map((p) => (tree.chain(p).length ? tree.name(p) : T.gone)).join(", ")) : T.seesAll);

export function Agents({ tree, agents, requests, simple, reload, onSee }: {
  tree: Tree; agents: Agent[]; requests: Schemas["Request"][]; simple: boolean; reload(): Promise<void>; onSee(id: string): void;
}) {
  const waiting = requests.filter((r) => !r.answeredAt), answered = requests.filter((r) => r.answeredAt);
  return (
    <main className="sheet">
      <h1>{T.agents}</h1>
      <p className="lead">{T.agentsText}</p>
      {waiting.length > 0 && (
        <section className="card">
          <h2>{T.waiting(waiting.length)}</h2>
          {waiting.map((r) => <Question key={r.id} tree={tree} request={r} reload={reload} onSee={onSee} />)}
        </section>
      )}
      {agents.length > 0 && (
        <section className="card">
          <h2>{T.connected}</h2>
          {agents.map((a) => <One key={a.id} tree={tree} agent={a} reload={reload} />)}
          {simple && <p className="small">{T.simpleText}</p>}
        </section>
      )}
      <Connect tree={tree} agents={agents} reload={reload} />
      {answered.length > 0 && (
        <details className="card">
          <summary>{T.answeredBefore(answered.length)}</summary>
          {answered.map((r) => <div key={r.id} className="said"><p><b>{r.agent ?? T.commandLine}</b> {r.text}</p><p>{T.you} {r.answer}</p></div>)}
        </details>
      )}
    </main>
  );
}

function Question({ tree, request, reload, onSee }: { tree: Tree; request: Schemas["Request"]; reload(): Promise<void>; onSee(id: string): void }) {
  const [text, setText] = useState("");
  const { busy, work, said } = useWork(reload);
  const about = request.about.filter((x) => tree.chain(x).length);
  return (
    <form className="said" onSubmit={(e) => { e.preventDefault(); void work(() => call("POST", `/requests/${request.id}/answer`, { text })); }}>
      <p><b>{request.agent ?? T.commandLine}</b> <span className="small">{time(request.askedAt)}</span></p>
      <p className="quote">{request.text}</p>
      {about.length > 0 && <p>{T.about} {about.map((x) => <button key={x} type="button" className="link" onClick={() => onSee(x)}>{tree.name(x)}</button>)}</p>}
      <label>{T.yourAnswer}<textarea value={text} maxLength={2000} rows={2} onChange={(e) => setText(e.target.value)} /></label>
      <div className="row"><button disabled={busy || !text.trim()}>{T.answer}</button></div>
      <p className="small">{T.answerText}</p>
      {said}
    </form>
  );
}

function State({ agent }: { agent: Agent }) {
  return agent.seenAt ? <span className="pill on">✓ {T.isConnected}</span> : <span className="pill">{T.notYet}</span>;
}

function One({ tree, agent, reload }: { tree: Tree; agent: Agent; reload(): Promise<void> }) {
  const [asking, setAsking] = useState(false);
  const { busy, work, said } = useWork(reload);
  const path = `/agents/${agent.id}`;
  return (
    <details className="source">
      <summary>{agent.name} <State agent={agent} /></summary>
      <div>
        <p>{seesText(tree, agent)} {agent.seenAt ? T.lastSeen(time(agent.seenAt)) : T.neverSeen}</p>
        <PlacePicker tree={tree} label={T.maySee} empty={T.everything} value={agent.places[0] ?? ""} onChange={(p) => work(() => call("PATCH", path, { places: p ? [p] : [] } satisfies Schemas["AgentChange"]))} />
        <HowTo agent={agent} />
        {asking ? (
          <div className="ask">
            <p>{T.disconnectText(agent.name)}</p>
            <div className="row">
              <button className="main" disabled={busy} onClick={() => work(() => call("DELETE", path))}>{T.disconnect}</button>
              <button onClick={() => setAsking(false)}>{T.cancel}</button>
            </div>
          </div>
        ) : <button className="link" onClick={() => setAsking(true)}>{T.takeBack}</button>}
        {said}
      </div>
    </details>
  );
}

function HowTo({ agent }: { agent: Agent }) {
  const [copied, setCopied] = useState(false);
  const program = PROGRAMS.find((p) => p.id === agent.program);
  const text = commandFor(agent);
  return (
    <div className="howto">
      <p>{program ? T.runThis(program.name) : T.pasteThis}</p>
      <textarea readOnly className="code" aria-label={program ? T.command : T.configuration} value={text} rows={program ? 3 : 9} onFocus={(e) => e.currentTarget.select()} />
      <div className="row"><button onClick={() => void navigator.clipboard.writeText(text).then(() => setCopied(true), () => undefined)}>{copied ? T.copied : T.copy}</button></div>
      {program && <p className="small">{T.programNote[program.id]} {program.tested ? T.testedLinux : T.untested}</p>}
    </div>
  );
}

/** Every known program is offered the same way, and none is chosen for the person. */
export function Connect({ tree, agents, reload }: { tree: Tree; agents: Agent[]; reload(): Promise<void> }) {
  const [program, setProgram] = useState<string>();
  const [name, setName] = useState("");
  const [place, setPlace] = useState("");
  const [made, setMade] = useState<string>();
  const { busy, work, said } = useWork(reload);
  const agent = agents.find((a) => a.id === made);
  const label = PROGRAMS.find((p) => p.id === program)?.name ?? name.trim();
  if (agent) return (
    <section className="card">
      <h2>{agent.name} <State agent={agent} /></h2>
      <HowTo agent={agent} />
      <p role="status">{agent.seenAt ? T.itWorks(agent.name) : T.thenAsk}</p>
      {!agent.seenAt && <p className="quote">{T.firstQuestion}</p>}
      <div className="row"><button onClick={() => { setMade(undefined); setProgram(undefined); setName(""); setPlace(""); }}>{T.another}</button></div>
    </section>
  );
  return (
    <form className="card" onSubmit={(e) => {
      e.preventDefault();
      void work(async () => setMade((await call<Agent>("POST", "/agents", { name: label, program: program === "other" ? "" : program, places: place ? [place] : [] } satisfies Schemas["NewAgent"])).id));
    }}>
      <h2>{T.connect}</h2>
      <p>{T.connectText}</p>
      <fieldset>
        <legend>{T.which}</legend>
        <div className="choices">
          {[...PROGRAMS, { id: "other", name: T.other }].map((p) => (
            <label key={p.id} className="check"><input type="radio" name="program" checked={program === p.id} onChange={() => setProgram(p.id)} />{p.name}</label>
          ))}
        </div>
      </fieldset>
      {program === "other" && <label>{T.itsName}<input value={name} maxLength={120} onChange={(e) => setName(e.target.value)} /></label>}
      {program && <PlacePicker tree={tree} label={T.maySee} empty={T.everything} value={place} onChange={setPlace} />}
      <div className="row"><button className={program ? "main" : ""} disabled={busy || !label}>{T.giveAccess}</button></div>
      <p className="small">{T.connectNote}</p>
      {said}
    </form>
  );
}
