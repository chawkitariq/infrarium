// What exists gets its code. The proof comes before the button: nothing real is created, changed or removed.
import { Check, FilePen, RefreshCw } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Copyable } from "./Accounts";
import { call, type Failure, type Schemas } from "./client";
import { useAll, useAttempt } from "./common";
import { Banner, Button, Figures, Line, More, Panel, Steps, toasts } from "./ds";
import type { Tree } from "./nest";
import { sourceName } from "./Source";
import { ago, T } from "./text";
import { word } from "./words";

type Draft = Schemas["CodeDraft"];
export const canWrite = (s: Schemas["Project"]) => s.path.startsWith("account:aws:");

/** The accounts that have no code at all, with what they hold. */
export function bare(world: Schemas["World"], tree: Tree) {
  const accounts = new Set(world.places.filter((p) => p.kind === "account").map((p) => p.id)), codes = new Set(world.sources.filter((s) => s.tool !== "account").map((s) => s.id));
  const of = (id: string) => tree.chain(id).find((x) => accounts.has(x));
  const coded = new Set(world.things.filter((t) => t.source && codes.has(t.source)).map((t) => of(t.id)));
  return world.sources.filter(canWrite).flatMap((s) => {
    const one = world.things.find((t) => t.source === s.id && t.prominence !== "detail");
    return one && !coded.has(of(one.id)) ? [{ id: s.id, name: sourceName(s) }] : [];
  });
}

export const BareLine = ({ of, onClick }: { of: ReturnType<typeof bare>[number]; onClick(): void }) => <Line start={<span className="mark agent"><FilePen aria-hidden /></span>} title={T.toCode} text={of.name} onClick={onClick} />;

/** A writing that failed while nobody was looking is told once, not started again. */
const missed = new Map<string, Failure>();

export function CodePanel({ id, onClose }: { id: string; onClose(): void }) {
  const { world } = useAll(), source = world.sources.find((s) => s.id === id), { busy, attempt, said } = useAttempt();
  const [draft, setDraft] = useState<Draft>(), [failed, setFailed] = useState<Failure>(), [round, setRound] = useState(0);
  const at = `/projects/${id}/code`, before = useRef("");
  useEffect(() => {
    let over = false, wait: ReturnType<typeof setTimeout>;
    const fresh = (e: unknown) => (e as Failure).code;
    // What was written stays while Infrarium is open, and writing goes on when this panel is closed.
    const last = () => call<Draft>("GET", at).then((d) => (d.things.length ? d : Promise.reject(new Error())));
    // A draft of before "Write it again" is not the one that is being written.
    const follow = () => { wait = setTimeout(() => void last().then((d) => { if (!over) { if (d.writtenAt === before.current) begin(); else setDraft(d); } }, begin), 3000); };
    const begin = () => {
      if (over) return;
      call<Draft>("POST", at).then((d) => !over && setDraft(d), (e) => {
        if (over) { if (fresh(e) !== "busy") missed.set(id, e as Failure); }
        else if (fresh(e) === "busy") follow();
        else setFailed(e as Failure);
      });
    };
    setDraft(undefined);
    setFailed(undefined);
    const late = missed.get(id);
    missed.delete(id);
    if (round) begin();
    else if (late) setFailed(late);
    else void last().then((d) => !over && setDraft(d), begin);
    return () => { over = true; clearTimeout(wait); };
  }, [id, at, round]);
  if (!source) return null;
  const keep = () => attempt(async () => {
    const folder = await window.infrarium.pickFolder();
    if (!folder) return;
    const { history } = await call<{ history: boolean }>("POST", `/projects/${id}/keep-code`, { folder });
    toasts.add({ title: history ? T.codeKept : `${T.codeKept} ${T.noHistory}` });
    onClose();
  });
  const again = <Button size="sm" variant="ghost" icon={RefreshCw} disabled={busy} onClick={() => { before.current = draft?.writtenAt ?? ""; setRound(round + 1); }}>{T.writeAgain}</Button>;
  const why = new Map<string, string[]>();
  for (const l of draft?.left ?? []) why.set(l.why, [...(why.get(l.why) ?? []), l.name]);
  return (
    <Panel title={T.putInCode} sub={sourceName(source)} onClose={onClose} footer={draft && <Button variant="primary" size="lg" full busy={busy} onClick={keep}>{T.keepCode}</Button>}>
      {!draft && !failed && <><Steps steps={[{ id: "write", title: T.writing, state: "now" }, { id: "prove", title: T.proving, state: "todo" }]} /><p role="status" className="muted small">{T.writingText}</p></>}
      {failed && <div role="alert" className="stack"><Banner tone="warn">{failed.message}</Banner>{failed.code === "tofu_missing" && <><p className="muted small">{T.inTerminal}</p><Copyable text="winget install --exact --id=OpenTofu.Tofu" /></>}<div>{again}</div></div>}
      {draft && <>
        <Banner tone="ok" icon={Check}><b>{T.nothingChanges}</b> {T.matches} <span className="muted">{ago(draft.writtenAt)}</span></Banner>
        <Figures rows={[[T.nowInCode, draft.things.length], [T.created, 0], [T.modified, 0], [T.deleted, 0]]} />
        {draft.left.length > 0 && <More title={T.leftOut(draft.left.length)}><div className="stack small">{[...why].map(([w, list]) => <p key={w}><b>{word(w)}</b><br /><span className="muted">{list.slice(0, 12).map((n) => (n.length > 40 ? `…${n.slice(-32)}` : n)).join(", ")}{list.length > 12 && " …"}</span></p>)}</div></More>}
        {draft.untold.length > 0 && <More title={T.untold(draft.untold.length)}><div className="stack small"><p className="muted">{T.untoldText}</p><pre className="code box">{draft.untold.join("\n")}</pre></div></More>}
        <More title={T.seeCode}><pre className="code box">{draft.files.filter((f) => f.name.endsWith(".tf")).map((f) => `# ${f.name}\n${f.text}`).join("\n")}</pre></More>
        <p className="muted small">{T.keepText}</p>
        <div>{again}</div>
        {said}</>}
    </Panel>
  );
}
