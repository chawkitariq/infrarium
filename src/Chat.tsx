// The conversation with Claude, beside the world.
import { ArrowUp, Download, RotateCcw, Square } from "lucide-react";
import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { Banner, Button, IconButton } from "./design";
import { Rich } from "./Rich";
import type { Talk } from "./talk";
import type { Words } from "./words";

const NONE: string[] = [];
export function Chat({ talk, W, starts, install, sureText, names = NONE, onName, gate }: { talk: Talk; W: Words; starts: string[]; sureText: string; /** What is in the world, by name, and how to show it */ names?: string[]; onName?(name: string): void; /** What Claude lacks to work, with its button */ gate?: ReactNode; install?: { open: boolean; run(): void } }) {
  useSyncExternalStore(talk.subscribe, talk.snapshot);
  const [text, setText] = useState(""), [sure, setSure] = useState(false), list = useRef<HTMLDivElement>(null);
  const send = (t: string, app?: true) => { if (talk.busy || !t.trim()) return; setText(""); setSure(false); void talk.send(t, app); };
  const down = () => { const l = list.current; if (l) l.scrollTop = talk.turns.length ? l.scrollHeight : 0; };
  useEffect(down, [talk.turns.length, talk.draft, talk.doing, talk.trouble, sure]); // eslint-disable-line
  // The panel above grows and shrinks: the last message stays in sight.
  useEffect(() => { const o = new ResizeObserver(down); o.observe(list.current!); return () => o.disconnect(); }, []); // eslint-disable-line
  return (
    <section className="chat" aria-label={W.chat}>
      <div className="top">
        <span className="who">Claude{talk.tier && <small> · {talk.tier === "complex" ? W.best : W.usual}</small>}</span>
        {install && <Button size="sm" icon={Download} onClick={install.run}>{install.open ? W.open : W.install}</Button>}
        {talk.turns.length > 0 && <IconButton icon={RotateCcw} label={W.again} side="top" onClick={() => setSure(true)} />}
      </div>
      <div className="list" ref={list} role="log" aria-live="polite">
        {!talk.turns.length && <div className="starts">{starts.map((s) => <Button key={s} full onClick={() => send(s, true)}>{s}</Button>)}</div>}
        {talk.turns.map((t, i) => <div key={i} className={`turn ${t.who}`}>{t.who === "claude" ? <Rich text={t.text} names={names} onName={onName} W={W} /> : t.text}{t.cut && <small> {W.cut}</small>}</div>)}
        {talk.busy && <div className="turn claude">{talk.draft && <Rich text={talk.draft} names={names} onName={onName} W={W} />}<small className="doing">{talk.doing ? `${talk.doing}…` : talk.draft ? "" : W.thinking}</small></div>}
        {talk.trouble && <Banner tone="warn">{W.trouble[talk.trouble]}</Banner>}
        {sure && <div className="banner warn"><p>{sureText}</p><div className="go"><Button size="sm" variant="danger" onClick={() => { setSure(false); talk.again(); }}>{W.again}</Button><Button size="sm" onClick={() => setSure(false)}>{W.keep}</Button></div></div>}
      </div>
      {gate}
      <form className="write" onSubmit={(e) => { e.preventDefault(); send(text); }}>
        <textarea id="message" rows={2} value={text} placeholder={W.write} aria-label={W.write} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); send(text); } }} />
        {talk.busy ? <IconButton icon={Square} label={W.stop} side="top" onClick={talk.stop} /> : <IconButton icon={ArrowUp} label={W.send} side="top" onClick={() => send(text)} />}
      </form>
    </section>
  );
}
