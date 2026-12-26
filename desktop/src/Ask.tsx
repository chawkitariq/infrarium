import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { cite } from "./ais";
import type { Schemas } from "./client";
import type { Tree } from "./nest";
import { language, T } from "./text";
import { explain } from "./words";

export interface Line { from: "you" | "agent" | "problem"; text: string }
export interface Talk { lines: Line[]; doing?: string; busy: boolean; tokens?: number; limit?: number }
export type Talks = Record<string, Talk>;
const NONE: Talk = { lines: [], busy: false };

/** The conversations with the built-in agents. They are kept while the window is open, and written nowhere. */
export function useTalks() {
  const [talks, setTalks] = useState<Talks>({});
  const change = useCallback((id: string, f: (t: Talk) => Talk) => setTalks((all) => ({ ...all, [id]: f(all[id] ?? NONE) })), []);
  useEffect(() => window.infrarium.onAgent((id, e) => change(id, (t) => {
    switch (e.type) {
      case "tool": return { ...t, doing: e.tool };
      case "answer": return { ...t, lines: [...t.lines, { from: "agent", text: e.text ?? "" }], tokens: e.tokens, limit: e.limit };
      case "problem": return { ...t, lines: [...t.lines, { from: "problem", text: explain({ code: e.code ?? "", message: e.message ?? "" }) }] };
      case "done": return { ...t, doing: undefined, busy: false };
    }
  })), [change]);
  const ask = useCallback(async (id: string, text: string, where: string) => {
    change(id, (t) => ({ ...t, busy: true, lines: [...t.lines, { from: "you", text }] }));
    // The engine may be gone, and the question must not wait for ever.
    const refusal = await window.infrarium.aiAsk(id, text, where, language()).catch(() => ({ code: "app", message: T.noEngine }));
    if (refusal) change(id, (t) => ({ ...t, busy: false, lines: refusal.code === "cancelled" ? t.lines.slice(0, -1) : [...t.lines, { from: "problem", text: explain(refusal) }] }));
    return !refusal;
  }, [change]);
  const reset = useCallback((id: string) => {
    void window.infrarium.aiReset(id);
    change(id, (t) => ({ ...t, lines: [] }));
  }, [change]);
  return { talks, ask, reset };
}

/** The numbers of the last answer, for the world to show. */
export const named = (talk?: Talk): string[] => {
  const last = talk?.lines.findLast((l) => l.from === "agent");
  return last ? cite(last.text).ids : [];
};

/** A question about what is on the screen, and the answer beside it. */
export function Ask({ tree, agents, agent, onAgent, talk = NONE, where, onAsk, onReset, onSee }: {
  tree: Tree; agents: Schemas["Agent"][]; agent: Schemas["Agent"]; onAgent(id: string): void; talk?: Talk; where: string; onAsk(id: string, text: string, where: string): Promise<boolean>; onReset(id: string): void; onSee(id: string): void;
}) {
  const [text, setText] = useState("");
  const end = useRef<HTMLDivElement>(null);
  const cited = useMemo(() => talk.lines.map((l) => (l.from === "agent" ? cite(l.text).parts : [{ text: l.text }])), [talk.lines]);
  useEffect(() => void end.current?.scrollIntoView({ block: "nearest" }), [talk.lines.length, talk.doing]);
  const send = async () => {
    const q = text.trim();
    if (!q || talk.busy) return;
    setText("");
    if (!(await onAsk(agent.id, q, where))) setText(q);
  };
  return (
    <section className="talk" aria-label={T.askTitle(agent.name)}>
      {agents.length > 1
        ? <select aria-label={T.askWho} value={agent.id} onChange={(e) => onAgent(e.target.value)}>{agents.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select>
        : <h2>{agent.name}</h2>}
      {talk.lines.length > 0 && !talk.busy && <button className="link" onClick={() => onReset(agent.id)}>{T.newTalk}</button>}
      {(talk.lines.length > 0 || talk.busy) && (
        <div className="lines" role="log">
          {talk.lines.map((l, i) => (
            <p key={i} className={l.from}>
              {cited[i]!.map((p, k) => ("text" in p ? <span key={k}>{p.text}</span>
                : tree.chain(p.id).length ? <button key={k} type="button" className="n" title={tree.name(p.id)} aria-label={`${p.n}: ${tree.name(p.id)}`} onClick={() => onSee(p.id)}>{p.n}</button>
                  : <span key={k} className="small"> ({T.notInWorld})</span>))}
            </p>
          ))}
          {talk.busy && <p className="small" role="status">{talk.doing ? T.doing[talk.doing] ?? T.thinking : T.thinking}</p>}
          <div ref={end} />
        </div>
      )}
      <form onSubmit={(e) => { e.preventDefault(); void send(); }}>
        <textarea rows={2} maxLength={4000} aria-label={T.askTitle(agent.name)} placeholder={T.askSomething} value={text} onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); void send(); } }} />
        {talk.busy ? <button type="button" onClick={() => void window.infrarium.aiStop(agent.id)}>{T.stop}</button> : <button className="main" disabled={!text.trim()}>{T.askIt}</button>}
      </form>
      {talk.tokens !== undefined && talk.limit && <p className="small">{T.used(talk.tokens, talk.limit)}</p>}
    </section>
  );
}
