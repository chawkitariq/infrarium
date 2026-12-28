import { ArrowRight, Cloud, FileCode2, FilePen, FolderSync, GitCompareArrows, RefreshCw, TriangleAlert } from "lucide-react";
import { useEffect, useState } from "react";
import { SignIn, Smaller } from "./Accounts";
import { canWrite } from "./Code";
import { call, type Failure, type Schemas } from "./client";
import { PlaceField, Problem, useAll } from "./common";
import { Badge, Banner, Button, Dialog, Facts, Field, Line, More, Select } from "./ds";
import { language, T, time } from "./text";
import { note, word } from "./words";

const names = (list: Schemas["Connection"][]) => list.map((c) => `${c.provider}:${c.name}`).sort().join("\n");
export const sourceName = (s: Schemas["Project"]) => `${s.name} / ${s.environment}`;

/** One source in a list: code in a folder, or an account and the sign-ins that open it. */
export function SourceLine({ source: s, path, onClick }: { source: Schemas["Project"]; path?: boolean; onClick(): void }) {
  const account = s.tool === "account", root = s.connections.some((c) => c.root), text = account ? T.openedBy(s.connections.map((c) => c.name).join(", ")) : path ? s.path : s.problem ? T.unreadableOne : s.trusted ? T.trusted : T.readOnlySource;
  return <Line start={account ? <Cloud aria-hidden /> : <FileCode2 aria-hidden />} title={sourceName(s)} text={text} onClick={onClick}
    end={<>{s.problem && <Badge tone="warn" icon={TriangleAlert}>{T.toFix}</Badge>}{root && <Badge tone="warn">{T.rootKey}</Badge>}{path && !account && <Badge>{s.trusted ? T.trusted : T.notTrusted}</Badge>}<ArrowRight aria-hidden /></>} />;
}

/** One project and environment: how fresh it is, and what a person can ask of it. */
export function SourceDialog({ id, onClose, onCode }: { id?: string; onClose(): void; onCode(id: string): void }) {
  const { world } = useAll(), source = world.sources.find((s) => s.id === id);
  return <Dialog open={!!source} onClose={onClose} title={source ? sourceName(source) : ""} text={source?.tool === "account" ? T.accountsText : source?.path}>{source && <Source key={source.id} source={source} onGone={onClose} onCode={() => onCode(source.id)} />}</Dialog>;
}

function Source({ source, onGone, onCode }: { source: Schemas["Project"]; onGone(): void; onCode(): void }) {
  const { world, tree, status, reload } = useAll();
  const [scene, setScene] = useState<Schemas["Scene"]>(), [chosen, setChosen] = useState(source.connections), [connections, setConnections] = useState<Schemas["Connection"][]>([]);
  const [busy, setBusy] = useState<string>(), [problem, setProblem] = useState<string>(), [asking, setAsking] = useState(false), [ended, setEnded] = useState(false);
  const path = `/projects/${source.id}`, account = source.tool === "account", root = source.connections.filter((c) => c.root);
  useEffect(() => void call<Schemas["Discovery"]>("GET", "/discover").then((d) => setConnections(d.connections), () => undefined), []);
  // The source object is new each time the world is read again.
  useEffect(() => void call<Schemas["Scene"]>("GET", `${path}/scene`).then(setScene, (e: Error) => setProblem(e.message)), [path, source]);

  const attempt = async (what: string, work: () => Promise<Schemas["Scene"] | void>) => {
    setBusy(what);
    setProblem(undefined);
    setEnded(false);
    try {
      const s = await work();
      if (s) setScene(s);
    } catch (e) {
      setProblem((e as Error).message);
      setEnded((e as Failure).code === "sign_in_ended");
    }
    await reload();
    setBusy(undefined);
  };
  // Another connection is another permission, so it is asked for again.
  const trusted = source.trusted && names(source.connections) === names(chosen);
  const providers = [...new Set(world.things.filter((t) => t.source === source.id).flatMap((t) => tree.providers(t.id)))].sort();
  const offered = providers.filter((p) => connections.some((c) => c.provider === p) || chosen.some((c) => c.provider === p));
  const ready = status?.tools.some((t) => t.found && /tofu|terraform/i.test(t.name));
  const compare = () => attempt(T.comparing, async () => {
    if (!trusted) {
      const refused = await window.infrarium.trust(source.id, chosen, language());
      if (refused) throw new Error(refused);
    }
    return call<Schemas["Scene"]>("POST", `${path}/compare`);
  });
  if (asking) return (
    <div className="stack loose">
      <p>{account ? T.forgetAccount : T.removeText}</p>
      <div className="row"><Button variant="danger" busy={!!busy} onClick={() => attempt("…", () => call<void>("DELETE", path).then(onGone))}>{T.removeYes}</Button><Button variant="ghost" onClick={() => setAsking(false)}>{T.cancel}</Button></div>
      {problem && <Problem>{problem}</Problem>}
    </div>
  );
  return (
    <div className="stack loose">
      {source.problem && <Banner tone="warn" icon={TriangleAlert}>{T.stale} <span className="code" lang="en">{word(source.problem)}</span></Banner>}
      {scene && <Facts rows={[[T.lastRead, time(scene.readAt)], ...(account ? [[T.keys, source.connections.map((c) => c.name).join(", ") || T.none], [T.accountHolds, scene.resources]] as [string, string | number][] : [[T.lastCompared, scene.comparedAt ? time(scene.comparedAt) : T.never], [T.inCode, scene.resources]] as [string, string | number][])]} />}
      {root.length > 0 && <div><Banner tone="warn" icon={TriangleAlert}>{T.rootText(root[0]!.name)}</Banner>{source.connections.length > root.length
        ? <Button size="sm" disabled={!!busy} onClick={() => attempt("…", async () => { for (const k of root) await call("POST", `${path}/forget-key`, { name: k.name }); })}>{T.dropRoot}</Button> : <Smaller />}</div>}
      <div className="stack">
        {account ? null : ready ? <>
          {offered.map((provider) => (
            <Field key={provider} label={T.connection(provider)}>{(p) => (
              <Select id={p.id} label={T.connection(provider)} value={chosen.find((c) => c.provider === provider)?.name ?? ""} options={[{ value: "", label: T.ownSetting }, ...connections.filter((c) => c.provider === provider).map((c) => ({ value: c.name, label: c.name }))]}
                onChange={(name) => setChosen([...chosen.filter((c) => c.provider !== provider), ...(name ? [{ provider, name }] : [])])} />
            )}</Field>
          ))}
          <Button variant="primary" icon={GitCompareArrows} full disabled={!!busy} busy={busy === T.comparing} onClick={compare}>{trusted ? T.compare : T.trustCompare}</Button>
          <p className="muted small">{T.compareText}</p>
        </> : <p className="muted">{T.toolMissing}</p>}
        <Button icon={account ? RefreshCw : FolderSync} variant={account ? "primary" : undefined} full disabled={!!busy} onClick={() => attempt(T.reading, () => call<Schemas["Scene"]>("POST", `${path}/refresh`))}>{account ? T.readAgain : T.reread}</Button>
        {account && canWrite(source) && <Button icon={FilePen} full disabled={!!busy} onClick={onCode}>{T.putInCode}</Button>}
        <p role="status" className="muted small">{busy ?? ""}</p>
        {problem && <Problem>{problem}</Problem>}
        {ended && source.connections[0] && <SignIn {...source.connections[0]} />}
      </div>
      <PlaceField label={T.filedIn} value={source.place ?? ""} own onChange={(place) => attempt("…", () => call<void>("PUT", `${path}/place`, { place }).then(() => undefined))} />
      {scene && scene.notes.length > 0 && <More title={T.notes(scene.notes.length)}><ul lang={account ? undefined : "en"} className="stack muted small">{scene.notes.map((n) => <li key={n}>{note(n)}</li>)}</ul></More>}
      <div><Button variant="ghost" size="sm" disabled={!!busy} onClick={() => setAsking(true)}>{T.remove}</Button></div>
    </div>
  );
}
