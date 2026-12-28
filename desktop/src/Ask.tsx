import { MessageCircle, Square, X } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ChangeCard, titleOf } from "./Change";
import { useDoing } from "./Agents";
import { cite } from "./ais";
import { Problem, useAll, type Agent } from "./common";
import { Avatar, Button, Empty, IconButton, Panel, Select } from "./ds";
import { ModelPick } from "./OwnAI";
import { language, T } from "./text";
import { explain } from "./words";

export interface Line { from: "you" | "agent" | "problem"; text: string; /** When it was said */ at?: string }
export interface Talk { lines: Line[]; doing?: string; busy: boolean; tokens?: number; limit?: number; /** The one that really answered. */ model?: string }
export type Talks = Record<string, Talk>;
const NONE: Talk = { lines: [], busy: false };

/** The conversations with the built-in agents. They are kept while the window is open, and written nowhere. */
export function useTalks() {
  const [talks, setTalks] = useState<Talks>({});
  const change = useCallback((id: string, f: (t: Talk) => Talk) => setTalks((all) => ({ ...all, [id]: f(all[id] ?? NONE) })), []);
  useEffect(() => window.infrarium.onAgent((id, e) => change(id, (t) => {
    switch (e.type) {
      case "tool": return { ...t, doing: e.tool };
      case "answer": return { ...t, lines: [...t.lines, { from: "agent", text: e.text ?? "" }], tokens: e.limit && e.tokens, limit: e.limit, model: e.model };
      case "problem": return { ...t, lines: [...t.lines, { from: "problem", text: explain({ code: e.code ?? "", message: e.message ?? "" }) }] };
      case "done": return { ...t, doing: undefined, busy: false };
    }
  })), [change]);
  const ask = useCallback(async (id: string, text: string, where: string) => {
    change(id, (t) => ({ ...t, busy: true, lines: [...t.lines, { from: "you", text, at: new Date().toISOString() }] }));
    // The engine may be gone, and the question must not wait for ever.
    const refusal = await window.infrarium.aiAsk(id, text, where, language()).catch(() => ({ code: "app", message: T.noEngine }));
    if (refusal) change(id, (t) => ({ ...t, busy: false, lines: refusal.code === "cancelled" ? t.lines.slice(0, -1) : [...t.lines, { from: "problem", text: explain(refusal) }] }));
    return !refusal;
  }, [change]);
  const reset = useCallback((id: string) => {
    void window.infrarium.aiReset(id);
    change(id, (t) => ({ ...NONE, busy: t.busy }));
  }, [change]);
  return { talks, ask, reset };
}

/** The numbers of the last answer, for the world to show. */
export const named = (talk?: Talk): string[] => {
  const last = talk?.lines.findLast((l) => l.from === "agent");
  return last ? cite(last.text).ids : [];
};

/** The first way to add, change and understand: say it to the agent, about what is on the screen. */
export function AskPanel({ agent, onAgent, where, level, about, change, onChange, onForget, onSee, onClose, onConnect}: { /** The change that is talked about */ change?: string; onChange(id: string): void; /** The place that is open. */ level: string; /** What it is about, when one thing is chosen. */ about?: string; agent?: Agent; onAgent(id: string): void; /** The same, for an agent */ where: string; onForget(): void; onSee(id: string): void; onClose(): void; onConnect(): void }) {
  const { agents, talks, atlas, onAsk, onReset, example, changes } = useAll(), doing = useDoing(), [text, setText] = useState("");
  const talk = (agent && talks[agent.id]) || NONE, end = useRef<HTMLDivElement>(null), step = agent && doing(agent);
  const cited = useMemo(() => talk.lines.map((l) => (l.from === "agent" ? cite(l.text).parts : [{ text: l.text }])), [talk.lines]);
  useEffect(() => void end.current?.scrollIntoView({ block: "nearest" }), [talk.lines.length, talk.doing]);
  if (!agent || example) return <Panel title={T.askAgent} onClose={onClose}><Empty icon={MessageCircle} title={T.noHelper} text={example ? T.notInExample : T.noHelperText} action={!example && <Button variant="primary" onClick={onConnect}>{T.connect}</Button>} /></Panel>;
  const send = async (q: string) => {
    if (!q || talk.busy) return;
    setText("");
    if (!(await onAsk(agent.id, q, where))) setText(q);
  };
  // What it proposed since this conversation began. What it replaced is no longer in the list.
  const since = talk.lines[0]?.at, made = since ? changes.filter((c) => c.agentName === agent.name && Date.parse(c.at) >= Date.parse(since) && c.id !== change) : [], subject = changes.find((c) => c.id === change);
  const same = agents.filter((a) => a.ai);
  const ideas = subject ? T.askChangeLike : about ? T.askAboutLike : T.askLike;
  return (
    <Panel title={T.askAgent} onClose={onClose}
      sub={<div className="row wrap picks">{same.length > 1 && <Select quiet label={T.askWho} value={agent.id} onChange={onAgent} options={same.map((a) => ({ value: a.id, label: a.name }))} />}<ModelPick key={agent.id} agent={agent} quiet /></div>}
      footer={<form className="stack" style={{ gap: 8 }} onSubmit={(e) => { e.preventDefault(); void send(text.trim()); }}>
        <div className="row small muted">{about || subject ? <><span className="ellipsis">{T.about} <b>{subject ? titleOf(subject) : atlas.name(about!)}</b></span><IconButton size="sm" icon={X} label={T.forgetAbout} onClick={onForget} /></> : <span className="ellipsis">{T.hereIs} <b>{level ? atlas.name(level) : T.allText.toLowerCase()}</b></span>}</div>
        <textarea className="input" rows={3} maxLength={4000} autoFocus aria-label={T.yourQuestion} placeholder={about || subject ? T.askChange : T.askSomething} value={text} onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); void send(text.trim()); } }} />
        {talk.busy ? <Button full icon={Square} onClick={() => void window.infrarium.aiStop(agent.id)}>{T.stop}</Button> : <Button type="submit" variant="agent" full disabled={!text.trim()}>{T.send}</Button>}
        {talk.tokens !== undefined && talk.limit && <p className="muted small">{T.usedOf(talk.tokens, talk.limit)}</p>}
      </form>}>
      {!talk.lines.length && !talk.busy ? (
        <div className="stack"><p className="muted">{T.askText}</p>{ideas.map((q) => <Button key={q} className="idea" onClick={() => (q.endsWith("…") ? setText(q.slice(0, -1)) : void send(q))}>{q}</Button>)}</div>
      ) : (
        <div className="talk" role="log">
          {talk.lines.map((l, i) => l.from === "you" ? <p key={i} className="said">{l.text}</p> : l.from === "problem" ? <Problem key={i}>{l.text}</Problem> : (
            <p key={i} className="answer">{cited[i]!.map((p, k) => ("text" in p ? <span key={k}>{p.text}</span>
              : atlas.has(p.id) ? <button key={k} type="button" className="ref" title={atlas.name(p.id)} aria-label={`${p.n}: ${atlas.name(p.id)}`} onClick={() => onSee(p.id)}>{p.n}</button>
                : <span key={k} className="muted small"> ({T.notInWorld})</span>))}</p>
          ))}
          {!talk.busy && made.map((c) => <ChangeCard key={c.id} change={c} onLook={() => onChange(c.id)} />)}
          {!talk.busy && talk.model && talk.model !== agent.ai?.model && <p className="muted small">{T.answeredWith(talk.model)}</p>}
          {talk.busy && <p className="row muted" role="status"><Avatar name={agent.name} busy />{step ?? (talk.doing ? T.doing[talk.doing] ?? T.thinking : T.thinking)}</p>}
          {!talk.busy && <div><Button size="sm" variant="ghost" onClick={() => onReset(agent.id)}>{T.newTalk}</Button></div>}
          <div ref={end} />
        </div>
      )}
    </Panel>
  );
}
