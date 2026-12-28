// Adding to the world. Everything here only reads, or writes on the map: nothing real is made.
import { ArrowLeft, Building2, Cloud, FileCode2, Folder, FolderOpen, MessageCircle, Pencil, Server, Terminal, TriangleAlert, type LucideIcon } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { Accounts } from "./Accounts";
import { shapeOfThing } from "./atlas";
import { call, type Schemas } from "./client";
import { PlaceField, useAll, useAttempt } from "./common";
import { Badge, Banner, Button, Checkbox, Empty, Facts, Field, Input, Line, More, Panel, Search, Select, toasts } from "./ds";
import type { WThing } from "./ds/world/layout";
import { Model } from "./ds/world/Model";
import { T } from "./text";

export type Way = "accounts" | "code" | "servers" | "places" | `place ${string}` | `thing ${string}` | /** Something new, seen as a change first */ `new ${string}`;
interface Props {
  way?: Way; onWay(w?: Way): void; onClose?(): void;
  /** Where new things go: the place one is in, when a person made it. */
  place: string; onPlace(id: string): void; onDraft?(t?: WThing): void; onAdded?(id?: string): void; /** Shows a proposal before it is decided. */ onChange?(id: string): void;
  /** Opens the talk with an agent. */
  onAsk?(): void;
  /** The place one was in, when nothing can be added there because it is read from code. */
  instead?: string;
}
const PLACES: [string, LucideIcon][] = [["site", Building2], ["host", Server], ["cloud", Cloud], ["group", Folder]];
const THINGS = ["compute", "database", "storage", "balancer", "policy", "gateway", "network", "other"] as const;
/** The rarer ones come with the places, or by their name. */
const RARE: readonly string[] = ["gateway", "network", "other"];
/** The way each provider writes a size, only as an example in an empty field. */
const SIZES: Record<string, Record<string, string>> = { aws: { compute: "t3.small", database: "db.t4g.small" }, azure: { compute: "Standard_B2s", database: "B_Standard_B1ms" } };
/** Whose public prices the engine has. */
const PRICED = ["aws"];
const told = (x: string) => void toasts.add({ title: T.added(x) });

export function Add(p: Props) {
  const { theme } = useAll(), [q, setQ] = useState("");
  if (p.way === "code") return <Code {...p} />;
  if (p.way === "accounts") return <Accounts back={<Back onWay={p.onWay} />} onClose={p.onClose} onAdded={p.onAdded} onCode={() => p.onWay("code")} />;
  if (p.way === "servers") return <Servers {...p} />;
  if (p.way && p.way !== "places") return <Hand key={p.way} {...p} way={p.way} />;
  const plain = (x: string) => x.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase(), like = (...x: (string | undefined)[]) => plain(x.join(" ")).includes(plain(q.trim()));
  const things = THINGS.filter((k) => like(T.thingKind[k], T.thingText[k])), places = PLACES.filter(([k]) => like(T.kind[k], T.placeText[k]));
  const pick = (some: readonly (typeof THINGS)[number][], as: "thing" | "new") => <div className="pick">{some.map((k) => <Line key={k} start={<Model kind={shapeOfThing({ id: "", kind: k, label: "" })} theme={theme} />} title={T.thingKind[k]} text={T.thingText[k]} onClick={() => p.onWay(`${as} ${k}`)} />)}</div>;
  const accounts = like(T.accounts, T.accountsShort) && <Line start={<Cloud aria-hidden />} title={T.accounts} text={T.accountsShort} onClick={() => p.onWay("accounts")} />;
  const code = like(T.code, T.codeShort) && <Line start={<FileCode2 aria-hidden />} title={T.code} text={T.codeShort} onClick={() => p.onWay("code")} />;
  const servers = like(T.servers, T.serversShort) && <Line start={<Terminal aria-hidden />} title={T.servers} text={T.serversShort} onClick={() => p.onWay("servers")} />;
  const usual = q ? things : things.filter((k) => !RARE.includes(k));
  const spots = places.map(([k, I]) => <Line key={k} start={<I aria-hidden />} title={T.kind[k]} text={T.placeText[k]} onClick={() => p.onWay(`place ${k}`)} />);
  if (p.way === "places") return <Panel title={T.byHandToo} sub={T.onlyMap} onBack={<Back onWay={p.onWay} />} onClose={p.onClose}><div>{spots}</div>{pick(THINGS, "thing")}</Panel>;
  // The first step asks where the infrastructure is, so what exists comes first there.
  if (!p.onClose) return <Panel title={T.add}><div><h3 className="h-section">{T.readIt}</h3>{accounts}{code}{servers}</div><div><h3 className="h-section">{T.placeByHand}</h3>{spots}</div><More title={T.thingByHand}>{pick(things, "thing")}</More></Panel>;
  return (
    <Panel title={T.add} onClose={p.onClose}>
      <Search label={T.whatToAdd} value={q} autoFocus onChange={(e) => setQ(e.target.value)} />
      {p.onAsk && (!q || (!things.length && !places.length && !accounts && !code && !servers)) && <Line start={<span className="mark agent"><MessageCircle aria-hidden /></span>} title={T.describeNeed} text={T.describeText} onClick={p.onAsk} />}
      {things.length > 0 && <div><h3 className="h-section">{T.createIt}</h3>{pick(usual, "new")}</div>}
      {(accounts || code || servers || !q || places.length > 0) && <div><h3 className="h-section">{T.showExisting}</h3>{accounts}{code}{servers}{q ? spots : <Line start={<Pencil aria-hidden />} title={T.byHandToo} text={T.placesShort} onClick={() => p.onWay("places")} />}</div>}
    </Panel>
  );
}

const Back = ({ onWay }: Pick<Props, "onWay">) => <button type="button" className="link small muted row" onClick={() => onWay()}><ArrowLeft aria-hidden size={14} />{T.add}</button>;
const key = (e: Pick<Schemas["Environment"], "directory" | "varFile">) => `${e.directory}\n${e.varFile ?? ""}`;

function Code({ onWay, onClose, onAdded }: Props) {
  const { world } = useAll(), { busy, attempt, said } = useAttempt();
  const [found, setFound] = useState<Schemas["Detection"]>(), [chosen, setChosen] = useState<string[]>([]), [adding, setAdding] = useState("");
  const pick = () => attempt(async () => {
    const path = await window.infrarium.pickFolder();
    if (!path) return;
    setChosen([]);
    setFound(undefined);
    setFound(await call("POST", "/detect", { path }));
  });
  const all = found?.environments ?? [], known = new Set(world.sources.filter((s) => s.path === found?.path).map(key));
  const free = all.filter((e) => !e.problem && !known.has(key(e))), only = all.length === 1 ? all[0] : undefined;
  // Several projects may have nothing to do with each other, so none is chosen for the person.
  const wanted = only ? free : free.filter((e) => chosen.includes(key(e)));
  const add = () => attempt(async () => {
    const added: string[] = [];
    try {
      for (const { directory, varFile, name } of wanted) {
        if (wanted.length > 1) setAdding(T.addingOne(added.length + 1, wanted.length, name));
        const p = await call<Schemas["Project"]>("POST", "/projects", { path: found!.path, directory, varFile });
        added.push(`${p.name} / ${p.environment}`);
      }
    } finally {
      setAdding("");
    }
    told(added.length === 1 ? added[0]! : T.nProjects(added.length));
  }).then((ok) => ok && onAdded?.());
  return (
    <Panel title={T.code} sub={T.codeText} onBack={<Back onWay={onWay} />} onClose={onClose}
      footer={found && all.length > 0 && !only?.problem ? <><Button variant="primary" size="lg" full busy={busy} disabled={!wanted.length} onClick={add}>{only ? (free.length ? T.import : T.alreadyAdded) : T.importChosen(wanted.length)}</Button><Button variant="ghost" full disabled={busy} onClick={pick}>{T.chooseOther}</Button></> : undefined}>
      {!found && <Empty icon={FolderOpen} title={T.whichFolder} text={T.folderText} action={<Button variant="primary" busy={busy} onClick={pick}>{T.choose}</Button>} />}
      {found && !all.length && <Empty icon={FolderOpen} title={T.noProject} text={found.path} action={<Button onClick={pick} busy={busy}>{T.chooseOther}</Button>} />}
      {only && <Facts rows={[[T.folder, found!.path], [T.environment, only.name], ...(only.problem ? [] : [[T.inCode, only.resources] as [string, number]])]} />}
      {only?.problem && <><div role="alert"><Banner tone="warn"><b>{T.unreadableCode}</b> <span className="code" lang="en">{only.problem}</span></Banner></div><p className="muted">{T.fixThenRetry}</p><Button onClick={pick} busy={busy}>{T.chooseOther}</Button></>}
      {all.length > 1 && <>
        <div><p className="h-section">{T.severalProjects(all.length)}</p><p className="muted">{T.severalText}</p></div>
        {free.length > 1 && <div><Button size="sm" disabled={busy} onClick={() => setChosen(wanted.length === free.length ? [] : free.map(key))}>{wanted.length === free.length ? T.chooseNone : T.chooseAll}</Button></div>}
        <div className="stack">{all.map((e) => (
          <Checkbox key={key(e)} label={e.name} hint={<>{e.directory !== "." && e.name !== e.directory && <span className="code">{e.directory} </span>}{e.problem && <span lang="en">{e.problem}</span>}</>} disabled={busy || !free.includes(e)} checked={known.has(key(e)) || chosen.includes(key(e))}
            end={<Badge tone={e.problem ? "warn" : undefined}>{known.has(key(e)) ? T.alreadyAdded : e.problem ? T.unreadableOne : T.resources(e.resources)}</Badge>} onChange={(on) => setChosen(on ? [...chosen, key(e)] : chosen.filter((c) => c !== key(e)))} />
        ))}</div></>}
      {(only ? [only] : wanted).some((e) => !e.problem && !e.resources) && <p className="muted small">{T.nothingRead}</p>}
      {adding && <p role="status">{adding}</p>}
      {said}
    </Panel>
  );
}

function Servers({ onWay, onClose, place, onPlace, onAdded }: Props) {
  const { world } = useAll(), { busy, attempt, said } = useAttempt();
  const [hosts, setHosts] = useState<string[]>(), [chosen, setChosen] = useState<string[]>([]);
  useEffect(() => void call<Schemas["Discovery"]>("GET", "/discover").then((d) => setHosts(d.sshHosts), () => setHosts([])), []);
  const known = new Set(world.things.map((t) => t.host));
  const add = () => attempt(async () => {
    let last: string | undefined;
    for (const host of chosen) last = (await call<{ id: string }>("POST", "/world/items", { sort: "thing", kind: "compute", name: host, host, parent: place } satisfies Schemas["NewItem"])).id;
    told(chosen.join(", "));
    setChosen([]);
    onAdded?.(last);
  });
  return (
    <Panel title={T.servers} sub={T.serversText} onBack={<Back onWay={onWay} />} onClose={onClose}
      footer={hosts?.length ? <Button variant="primary" size="lg" full busy={busy} disabled={!chosen.length} onClick={add}>{T.addChosen(chosen.length)}</Button> : undefined}>
      {hosts && !hosts.length && <Empty icon={Terminal} title={T.noServers} text={T.noServersText} />}
      <div className="stack">{hosts?.map((h) => <Checkbox key={h} label={h} disabled={known.has(h)} checked={known.has(h) || chosen.includes(h)} end={known.has(h) && <Badge>{T.alreadyAdded}</Badge>} onChange={(on) => setChosen(on ? [...chosen, h] : chosen.filter((x) => x !== h))} />)}</div>
      {chosen.length > 0 && <PlaceField label={T.where} value={place} onChange={onPlace} />}
      {said}
    </Panel>
  );
}

function Hand({ way, onWay, onClose, instead, place, onPlace, onDraft, onAdded, onChange }: Props & { way: Way }) {
  const { theme, world, tree } = useAll(), { busy, attempt, said } = useAttempt();
  const [sort, kind] = way.split(" ") as ["place" | "thing" | "new", string], isThing = sort !== "place", label = (isThing ? T.thingKind : T.kind)[kind]!;
  const used = (x: string) => [...world.places, ...world.things].some((y) => y.origin === "hand" && y.name.toLowerCase() === x.toLowerCase());
  /** A name to start from, so that one click is enough. */
  const [name, setName] = useState(() => { if (!isThing) return ""; let x = label; for (let n = 2; used(x); n++) x = `${label} ${n}`; return x; });
  const draft = useMemo<WThing | undefined>(() => (isThing ? { id: "draft", name: name.trim() || label, kind: shapeOfThing({ id: "", kind: kind as "other", label: "" }), place, change: "add" } : undefined), [isThing, name, label, kind, place]);
  useEffect(() => { onDraft?.(draft); return () => onDraft?.(undefined); }, [draft]); // eslint-disable-line
  const taken = name.trim() && used(name.trim());
  // A new one is seen with its cost before anyone decides. The place says which provider would make it.
  const fresh = sort === "new", sized = fresh && (kind === "compute" || kind === "database"), [size, setSize] = useState(""), [engine, setEngine] = useState("postgres"), [disk, setDisk] = useState("20");
  const provider = tree.providers(place)[0] ?? "";
  let proposed = "";
  const propose = () => attempt(async () => {
    const facts = sized && size.trim() ? [{ name: "Size", value: size.trim() }, ...(kind === "database" ? [{ name: "Engine", value: engine }, ...(disk.trim() ? [{ name: "Storage (GB)", value: disk.trim() }] : [])] : [])] : [];
    proposed = (await call<Schemas["ChangePreview"]>("POST", "/changes", { title: T.does.create!(name.trim()), operations: [{ do: "add", sort: "thing", kind, name: name.trim(), parent: place || undefined, facts }] } satisfies Schemas["NewChange"])).change.id;
  }).then((ok) => { if (ok) { onDraft?.(undefined); onChange?.(proposed); } }); // once it is in the list
  return (
    <form style={{ height: "100%" }} onSubmit={(e) => { e.preventDefault(); if (name.trim() && fresh) void propose(); else if (name.trim()) void attempt(async () => {
      const made = await call<{ id: string }>("POST", "/world/items", { sort: isThing ? "thing" : "place", kind, name: name.trim(), parent: place } satisfies Schemas["NewItem"]);
      told(name.trim());
      onDraft?.(undefined);
      onAdded?.(made.id);
    }); }}>
      <Panel title={label} sub={(isThing ? T.thingText : T.placeText)[kind]} start={draft && <Model kind={draft.kind} theme={theme} size={48} />} onBack={<Back onWay={onWay} />} onClose={onClose}
        footer={<><Button type="submit" variant="primary" size="lg" full busy={busy} disabled={!name.trim()}>{fresh ? T.seeChange : T.addToMap}</Button><p className="muted small" style={{ textAlign: "center" }}>{fresh ? T.createText : T.onlyMap}</p></>}>
        {instead && <Banner icon={TriangleAlert}>{T.insteadOf(instead)}</Banner>}
        <PlaceField label={T.where} value={place} current={place ? tree.name(place) : undefined} onChange={onPlace} />
        <Field label={T.name} hint={taken ? T.sameName : undefined}>{(p) => <Input {...p} autoFocus onFocus={(e) => e.target.select()} value={name} maxLength={120} placeholder={T.nameLike[kind] ?? label} onChange={(e) => setName(e.target.value)} />}</Field>
        {sized && <Field label={T.size} hint={!PRICED.includes(provider) ? T.noPriceHere : size.trim() ? undefined : T.sizeHint}>{(p) => <Input {...p} value={size} maxLength={60} placeholder={SIZES[provider]?.[kind]} onChange={(e) => setSize(e.target.value)} />}</Field>}
        {sized && kind === "database" && <><Field label={T.engine}>{(p) => <Select id={p.id} label={T.engine} value={engine} onChange={setEngine} options={[{ value: "postgres", label: "PostgreSQL" }, { value: "mysql", label: "MySQL" }, { value: "mariadb", label: "MariaDB" }]} />}</Field>
          <Field label={T.storageGB}>{(p) => <Input {...p} inputMode="numeric" value={disk} maxLength={6} onChange={(e) => setDisk(e.target.value.replace(/\D/g, ""))} />}</Field></>}
        {said}
      </Panel>
    </form>
  );
}
