// The accounts of providers. A sign-in that is already on this computer is a key, the account it opens is a place.
import { Check, RefreshCw } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { call, type Failure, type Schemas } from "./client";
import { useAll } from "./common";
import { Badge, Banner, Button, Checkbox, Field, Input, More, Panel, toasts } from "./ds";
import { T } from "./text";

type Access = Schemas["AccountAccess"];
interface One { provider: string; name: string }
const key = (o: One) => `${o.provider}\n${o.name}`;

/** How to get each tool and sign in. A provider that is not here has nothing to copy. */
const HOW: Record<string, { get: string[]; link?: string; signIn(name?: string): string[]; more(name: string): string }> = {
  aws: { get: ["winget install Amazon.AWSCLI"], signIn: (n) => [`aws login${n && n !== "default" ? ` --profile ${n}` : ""}`], more: (n) => `aws login --profile ${n}` },
  cloudflare: { get: ["winget install OpenJS.NodeJS.LTS", "npm install --global cf"], signIn: (n) => [n && n !== "default" ? `cf auth create ${n}` : "cf auth login"], more: (n) => `cf auth create ${n}` },
};

export function Copyable({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  return <div className="row"><code className="code box grow">{text}</code><Button size="sm" onClick={() => void navigator.clipboard.writeText(text).then(() => setCopied(true), () => undefined)}>{copied ? T.copied : T.copy}</Button></div>;
}

/** A key that may do everything is accepted to read, and a smaller one is offered. */
export const Smaller = () => <More title={T.smallerKey}><div className="stack small">
  <p>{T.smallerText}</p><p>{T.smallerOne} <span className="code">ReadOnlyAccess</span>, <span className="code">SignInLocalDevelopmentAccess</span></p><Copyable text="aws login --profile lecture" /><p>{T.smallerThen}</p>
</div></More>;

/** What to run when a sign-in has ended. */
export const SignIn = ({ provider, name }: One) => <div className="stack">{(HOW[provider]?.signIn(name) ?? []).map((c) => <Copyable key={c} text={c} />)}</div>;

export function Accounts({ back, onClose, onAdded, onCode }: { back: ReactNode; onClose?(): void; onAdded?(id?: string): void; onCode(): void }) {
  const { world, reload } = useAll();
  const [found, setFound] = useState<Access[]>(), [chosen, setChosen] = useState<string[]>([]), [spaces, setSpaces] = useState<Record<string, string>>({});
  const [reading, setReading] = useState(""), [failed, setFailed] = useState<(One & { code?: string; message: string })[]>([]), [looking, setLooking] = useState(false);
  const look = () => {
    setLooking(true);
    return call<Access[]>("GET", "/accounts").then(setFound, (e: Error) => { setFound([]); setFailed([{ provider: "", name: "", message: e.message }]); }).finally(() => setLooking(false));
  };
  useEffect(() => void look(), []);
  const title = (id: string) => found?.find((p) => p.provider === id)?.title ?? id;
  const known = new Set(world.sources.filter((s) => s.tool === "account").flatMap((s) => s.connections.map(key)));
  const all = (found ?? []).flatMap((p) => p.names.map((name) => ({ provider: p.provider, name }))), wanted = all.filter((o) => chosen.includes(key(o)) && !known.has(key(o)));
  const missing = (found ?? []).filter((p) => !p.installed || !p.names.length), busy = !!reading;

  const connect = async () => {
    setFailed([]);
    const groups = new Map(world.places.filter((p) => p.origin === "hand" && p.kind === "group" && !p.parent).map((p) => [p.name.toLowerCase(), p.id]));
    const trouble: typeof failed = [];
    let last: string | undefined;
    const done = new Set<string>();
    for (const o of wanted) {
      setReading(T.readingAccount(`${title(o.provider)} · ${o.name}`));
      try {
        const list = await call<Schemas["Project"][]>("POST", "/accounts", { provider: o.provider, name: o.name } satisfies Schemas["ConnectRequest"]);
        const space = list.every((p) => p.place) ? "" : (spaces[key(o)] ?? "").trim(); // made only for an account that could be read
        if (space && !groups.has(space.toLowerCase())) groups.set(space.toLowerCase(), (await call<{ id: string }>("POST", "/world/items", { sort: "place", kind: "group", name: space } satisfies Schemas["NewItem"])).id);
        if (space) for (const p of list) if (!p.place) await call("PUT", `/projects/${p.id}/place`, { place: groups.get(space.toLowerCase()) } satisfies Schemas["MoveRequest"]);
        list.forEach((p) => done.add(p.id));
        last = list[0]?.id;
        setChosen((c) => c.filter((x) => x !== key(o)));
      } catch (e) {
        trouble.push({ ...o, code: (e as Failure).code, message: (e as Error).message });
      }
      await reload();
    }
    setReading("");
    setFailed(trouble);
    if (done.size) toasts.add({ title: T.connected(done.size) });
    if (done.size && !trouble.length) onAdded?.(last);
  };

  return (
    <Panel title={T.accounts} sub={T.accountsText} onBack={back} onClose={onClose}
      footer={all.length ? <Button variant="primary" size="lg" full busy={busy} disabled={!wanted.length} onClick={() => void connect()}>{T.connectThese(wanted.length)}</Button> : undefined}>
      {failed.map((f) => <div key={key(f)} role="alert"><Banner tone="warn"><b>{f.name}</b> {f.message}</Banner>
        {f.code === "sign_in_ended" && <SignIn {...f} />}</div>)}
      {all.length > 0 && <div className="stack">{all.map((o) => { const k = key(o), on = known.has(k), sel = !on && chosen.includes(k); return <div key={k} className="stack">
        <Checkbox label={o.name} hint={title(o.provider)} disabled={on || busy} checked={on || sel} end={on && <Badge icon={Check}>{T.isConnected}</Badge>} onChange={(v) => setChosen(v ? [...chosen, k] : chosen.filter((x) => x !== k))} />
        {sel && <Field label={T.spaceOf(o.name)}>{(p) => <Input {...p} list="spaces" value={spaces[k] ?? ""} maxLength={60} disabled={busy} placeholder={T.spaceLike} onChange={(e) => setSpaces({ ...spaces, [k]: e.target.value })} />}</Field>}
      </div>; })}<datalist id="spaces">{[...new Set([...world.places.filter((p) => p.origin === "hand" && p.kind === "group" && !p.parent).map((p) => p.name), ...Object.values(spaces).filter(Boolean)])].map((n) => <option key={n} value={n} />)}</datalist></div>}
      {reading && <p role="status" className="muted">{reading}</p>}
      {missing.map((p) => <More key={p.provider} title={p.installed ? T.noSignIn(p.title) : T.noTool(p.title)}><div className="stack">
        <p className="muted small">{T.inTerminal}</p>
        {[...(p.installed ? [] : HOW[p.provider]?.get ?? []), ...(HOW[p.provider]?.signIn() ?? [])].map((c) => <Copyable key={c} text={c} />)}
      </div></More>)}
      {all.length > 0 && <More title={T.anotherAccount}><div className="stack"><p className="muted small">{T.anotherText}</p>{found!.filter((p) => p.installed && p.names.length).map((p) => <Copyable key={p.provider} text={HOW[p.provider]?.more(T.keyLike) ?? ""} />)}</div></More>}
      {found && <div className="row"><Button size="sm" variant="ghost" icon={RefreshCw} busy={looking} disabled={busy} onClick={() => void look()}>{T.lookAgain}</Button>{!all.length && <Button size="sm" variant="ghost" onClick={onCode}>{T.code}</Button>}</div>}
    </Panel>
  );
}
