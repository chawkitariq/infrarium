// The real accounts, seen from above. Everything here was read at some time, and says when.
import { ArrowLeft, Boxes, ExternalLink, Eye, FolderOpen, MessageCircle, RefreshCw, TriangleAlert } from "lucide-react";
import type { Host } from "./shop/shown";
import { useCallback, useEffect, useMemo, useState, useSyncExternalStore, type ReactNode } from "react";
import { Badge, Banner, Button, Facts, IconButton, More } from "./design";
import { World, type Pin } from "./design/world/World";
import { approve, type Change } from "./change";
import { consoleOf } from "./console";
import { draw, INTERNET, SKETCH, type Account, type Real } from "./real";
import { dollars, total, type Cost } from "./cost";
import { standing } from "./code";
import { CopyIt } from "./Rich";
import { lineOf } from "./run";
import { numbered } from "./real-tools";
import type { Talk } from "./talk";
import type { Words } from "./words";

export type Access = "granted" | "prompt" | "denied" | "unavailable" | "elsewhere";

export function RealView({ host, real, talk, W, lang, access, onAccess, install, head, aside }: { host: Host; real: Real; talk: Talk; W: Words; lang: string; access: Access; onAccess(manage?: boolean): void; install?: { open: boolean; run(): void }; head: ReactNode; aside: ReactNode }) {
  useSyncExternalStore(talk.subscribe, talk.snapshot);
  const { accounts, shown } = real.state, [level, setLevel] = useState(""), [selected, setSelected] = useState<string>(), [problem, setProblem] = useState(""), [, tick] = useState(0);
  // Drawn again only when something was read or moved, not at each word of Claude.
  const drawn = `${lang} ${accounts.map((a) => [a.id, a.name, a.readAt, a.reading.done, a.reading.items.length].join()).join(" ")} ${real.state.change?.seq} ${real.state.change?.state} ${JSON.stringify(real.state.sketch ?? "")}`, d = useMemo(() => draw(accounts, W, real.state.change, real.state.sketch), [drawn, W]); // eslint-disable-line
  const theme = useTheme(host), here = d.places.some((p) => p.id === level) ? level : "", one = selected ? d.seen.get(selected) : undefined, pointed = shown?.ids.every((id) => id === INTERNET || d.seen.has(id)) ? shown : undefined;
  useEffect(() => { document.documentElement.dataset.theme = theme; document.documentElement.lang = lang; }, [theme, lang]);
  useEffect(() => { const t = setInterval(() => tick((n) => n + 1), 30_000); return () => clearInterval(t); }, []);
  // Claude points: one goes where all of it can be seen.
  useEffect(() => { if (!pointed) return; const at = new Set(pointed.ids.map((id) => d.seen.get(id)?.place ?? "")); setLevel(at.size === 1 ? [...at][0]! : ""); if (pointed.open) { setSelected(pointed.ids[0]); real.state.shown = undefined; } else setSelected(undefined); }, [shown]); // eslint-disable-line
  useEffect(() => {
    const { short } = numbered(real, W), place = d.places.find((p) => p.id === here)?.name;
    talk.looking = `The person looks at ${place ?? "everything"}${one ? ` and selected ${short.get(one.id)} "${one.item.name}"` : ""}.${access === "granted" ? "" : " The app has NO ACCESS to the computer now: no reading, no GitHub, no command. The person gives it with the button just above where they write."}`;
  }, [talk, real, W, d, here, one, access]);

  const going = useMemo(() => new Map(d.things.filter((t) => t.change).map((t) => [t.id, t.change === "remove" ? W.going : t.id.startsWith(`${SKETCH}/`) ? W.ideaTag : W.tag[t.change!]])), [d, W]);
  const note = useCallback((id: string) => going.get(id) ?? (d.seen.get(id)?.alerts.map((a) => W.alerts[a]).join(", ") || undefined), [d, W, going]);
  const placeLabel = useCallback((id: string) => {
    const l = [...d.seen.values()].filter((s) => s.place === id || s.place.startsWith(`${id}/`)), n = l.filter((s) => s.alerts.length).length;
    if (id === SKETCH) return { icon: Boxes, text: W.things(real.state.sketch?.things.length ?? 0) };
    return { icon: Boxes, text: l.length ? W.things(l.length) : (accounts.find((a) => `${a.provider}/${a.id}` === id)?.settings ? W.settings(accounts.find((a) => `${a.provider}/${a.id}` === id)!.settings!) : W.emptyPlace), alert: n ? W.check(n) : undefined };
  }, [d, W]);
  const pins = useMemo<Pin[]>(() => (pointed?.ids ?? []).map((id, i) => ({ at: id, key: id, className: "num", label: `${i + 1}`, body: i + 1, onClick: () => setSelected(id) })), [pointed]), lit = useMemo(() => pins.map((p) => p.at), [pins]);

  const change = real.state.change && real.state.change.state !== "dropped" ? real.state.change : undefined, names = (c: Change) => c.acts.map((a) => a.name);
  // A proposal is seen where it happens.
  useEffect(() => { if (change?.state !== "proposed") return; const at = new Set(change.acts.map((a) => d.seen.get(a.id)?.place ?? "")); setSelected(undefined); setProblem(""); setLevel(at.size === 1 ? [...at][0]! : ""); }, [change?.seq]); // eslint-disable-line
  const command = real.state.command && real.state.command.state !== "dropped" ? real.state.command : undefined, sketch = real.state.sketch;
  useEffect(() => { if (sketch) { setSelected(undefined); setLevel(SKETCH); } }, [sketch]); // eslint-disable-line
  useEffect(() => { if (command?.state === "proposed") { setSelected(undefined); setProblem(""); } }, [command?.seq]); // eslint-disable-line
  const go = async (seq: number) => {
    setProblem("");
    if (access !== "granted") return onAccess(access === "denied");
    try { void talk.report(`${await real.launch(seq)}\nDis le résultat en une ou deux phrases, puis continue ce que la personne avait demandé.`); } catch (e) { setProblem((e as Error).message === "old" ? W.old : W.noStart); }
  };
  const agree = async (c: Change) => {
    setProblem("");
    if (access !== "granted") return onAccess(access === "denied");
    try { await approve(real, c.seq, talk.tell); } catch (e) { return setProblem((e as Error).message === "old" ? W.old : W.noStart); }
    void talk.report("La personne a appuyé sur le bouton. Le résultat de l'action est dans le monde ci-dessus. Dis-le en une ou deux phrases, avec ce qui reste éventuellement à faire. Ne propose rien d'autre sans qu'elle le demande.");
  };
  const signin = real.state.door, enter = async () => {
    const at = signin!;
    if (access !== "granted") return onAccess(access === "denied");
    if (await real.signIn().catch(() => false)) void talk.report(at.provider === "tofu" || at.provider === "github" ? `${at.provider === "tofu" ? W.toolDone : W.hubDone} Continue ce qu'elle avait demandé.` : `${W.doorDone(W.providers[at.provider as "aws"], at.key)} Regarde de nouveau l'ordinateur, puis lis ce compte s'il n'est pas déjà lu.`);
  };
  const price = (c: Cost | string) => (typeof c === "string" ? c : <><b className="sum">{W.month(dollars(total(c), lang))}</b>{c.lines.length > 1 && <span className="lines">{c.lines.map((l) => `${l.name} ${dollars(l.month, lang)}`).join(", ")}</span>}<span className="lines">{c.note}</span></>);
  const [checking, setChecking] = useState(false), halt = real.state.stopped;
  const verify = async () => {
    const a = accounts.find((x) => x.provider === "aws" && x.id === halt?.account); setProblem("");
    if (access !== "granted") return onAccess(access === "denied");
    if (!a) return;
    setChecking(true); try { await standing(real, a); } catch { setProblem(W.checkFailed); } setChecking(false); talk.tell();
  };
  /** What a stopped creation left, and the two ways out. */
  const left = halt && <div className="banner warn halt"><b>{W.halted}</b><p>{!halt.made ? W.haltedUnknown : !halt.made.length ? W.haltedNone : `${W.made(halt.made.length)}. ${halt.made.some((m) => m.paid) ? `${W.paidNow} : ${halt.made.filter((m) => m.paid).map((m) => m.name).join(", ")}.` : W.paidNone}`}</p>
    {!!halt.made?.length && <More title={W.settings(halt.made.length)}><p>{halt.made.map((m) => `${m.type.replace(/^aws_/, "")} ${m.name}`).join(" ; ")}</p></More>}
    <div className="go">{!halt.made ? <Button size="sm" variant="primary" busy={checking} onClick={() => void verify()}>{W.checkIt}</Button> : <Button size="sm" variant="primary" disabled={talk.busy} onClick={() => void talk.send(W.finishAsk, true)}>{W.finish}</Button>}<Button size="sm" disabled={talk.busy} onClick={() => void talk.send(W.undoAsk, true)}>{W.undo}</Button></div></div>;
  const folder = (path: string[]) => <Button size="sm" icon={FolderOpen} onClick={() => void real.pc().then((pc) => pc.show(path)).catch(() => undefined)}>{W.folder}</Button>;
  const leave = () => { real.state.change = { ...change!, state: "dropped" }; talk.tell(); };
  const when = (a: Account) => {
    const job = real.jobs.get(`${a.provider}/${a.id}`);
    if (job && !job.over) return W.reading(a.reading.done, a.reading.total);
    if (!a.readAt) return W.never;
    const m = Math.round((a.readAt - Date.now()) / 60_000), f = new Intl.RelativeTimeFormat(lang, { numeric: "auto" });
    return W.readAt(m > -60 ? f.format(m, "minute") : m > -2880 ? f.format(Math.round(m / 60), "hour") : f.format(Math.round(m / 1440), "day"));
  };
  const reread = (a: Account) => { setProblem(""); if (access !== "granted") return onAccess(access === "denied"); real.read(a.provider, a.id).catch((e: Error) => setProblem(e.message)); };
  const list = (title: string, ids: string[]) => ids.length > 0 && <div className="share"><span className="muted">{title}</span><div className="links">{ids.slice(0, 8).map((id) => <Button key={id} size="sm" onClick={() => setSelected(id)}>{d.seen.get(id)!.item.name}</Button>)}</div></div>;
  const checks = [...d.seen.values()].filter((s) => s.alerts.length).length, lacks = [...new Set(accounts.flatMap((a) => a.reading.lacks.map((l) => `${W.providers[a.provider]} ${a.name}, ${W.what[l.topic as keyof Words["what"]] ?? l.topic}${l.region ? ` (${W.regions[l.region] ?? l.region})` : ""}`)))];
  const inside = one && d.places.find((p) => p.id === one.place), value = (v: string) => (v.startsWith("public ") ? W.accessOpen : v === "locked" ? W.accessLocked : v === "true" ? W.yes : v === "false" ? W.no : v);

  const door = access === "elsewhere" ? { text: W.needApp, go: install && <Button full variant="primary" onClick={install.run}>{install.open ? W.open : W.install}</Button> }
    : access === "prompt" ? { text: W.allowText, go: <Button full variant="primary" onClick={() => onAccess()}>{W.allow}</Button> }
    : access === "denied" ? { text: W.denied, go: <Button full variant="primary" onClick={() => onAccess(true)}>{W.change}</Button> }
    : access === "unavailable" ? { text: W.unavailable, go: <Button full onClick={() => onAccess()}>{W.retry}</Button> } : undefined;
  return (
    <main className="view talks">
      <div className="sky">
        <div className="head">{head}{accounts.length > 0 && <Badge icon={Eye}>{W.readOnly}</Badge>}</div>
        <div className="corner">{here && <IconButton icon={ArrowLeft} label={W.up} side="bottom" onClick={() => setLevel("")} />}</div>
        <World {...d} level={here} onLevel={setLevel} selected={selected} onSelect={(id) => setSelected(id === INTERNET ? undefined : id)} theme={theme} placeLabel={placeLabel} note={note} pins={pins} lit={lit} inset={{ top: 76 }} />
      </div>
      <section className="say" aria-live="polite">
        {one ? <>
          <div className="go"><IconButton icon={ArrowLeft} label={W.back} side="top" onClick={() => setSelected(undefined)} /><h1>{one.item.name}</h1></div>
          <p>{W.what[one.item.what]}{inside && `, ${inside.name}`}. {when(one.account)}.</p>
          {one.alerts.length > 0 && <Badge tone="warn" icon={TriangleAlert}>{one.alerts.map((a) => W.alerts[a]).join(", ")}</Badge>}
          <Facts rows={Object.entries(one.item.facts).map(([k, v]) => [W.facts[k as keyof Words["facts"]], value(v!)])} />
          {list(W.sends, one.to.filter((t) => t.how === "sends").map((t) => t.id))}{list(W.reaches, one.to.filter((t) => t.how === "reaches").map((t) => t.id))}{list(W.from, one.from)}
          <a className="out" href={consoleOf(one.account, one.item)} target="_blank" rel="noopener noreferrer">{W.console(W.providers[one.account.provider])}<ExternalLink size={13} aria-hidden /></a>
          <div className="end"><Button full icon={MessageCircle} disabled={talk.busy} onClick={() => void talk.send(W.tell(one.item.name), true)}>{W.ask}</Button></div>
        </> : signin?.provider === "github" ? <>
          <h1>{W.hubTitle}</h1><p>{signin.code ? W.hubCode : signin.state === "open" ? W.doorWait : W.hubText}</p>
          {signin.code && <div className="code"><CopyIt text={signin.code} W={W} /></div>}
          <div className="end">{signin.state === "failed" && <Banner tone="warn">{W.doorFailed}</Banner>}{signin.code ? <a className="btn primary full" href="https://github.com/login/device" target="_blank" rel="noopener noreferrer">{W.hubPage}</a> : <Button full variant="primary" busy={signin.state === "open"} disabled={talk.busy} onClick={() => void enter()}>{W.doorGo}</Button>}<Button full onClick={() => { real.state.door = undefined; talk.tell(); }}>{W.close}</Button></div>
        </> : signin ? <>
          <h1>{signin.provider === "tofu" ? W.toolTitle : W.door(W.providers[signin.provider])}</h1><p>{signin.provider === "tofu" ? (signin.state === "open" ? W.toolWait : W.toolText) : signin.state === "open" ? W.doorWait : W.doorText(signin.key)}</p>
          <div className="end">{signin.state === "failed" && <Banner tone="warn">{signin.provider === "tofu" ? W.toolFailed : W.doorFailed}</Banner>}<Button full variant="primary" busy={signin.state === "open"} disabled={talk.busy} onClick={() => void enter()}>{signin.provider === "tofu" ? W.toolGo : W.doorGo}</Button><Button full onClick={() => { real.state.door = undefined; talk.tell(); }}>{W.close}</Button></div>
        </> : command ? <>
          <h1>{command.state === "proposed" ? W.runTitle : W.runs[command.state as keyof Words["runs"]]}</h1><p>{command.why}</p>
          <pre className="cmd">{lineOf(command.program, command.args)}</pre>
          {command.state === "proposed" && <><Badge tone={command.removes ? "danger" : "warn"} icon={TriangleAlert}>{command.removes ? W.runRemoves : W.runUnknown}</Badge><dl><div><dt>{W.effect}</dt><dd>{command.effect}</dd></div></dl></>}
          {command.out && <More title={W.printed}><pre className="cmd">{command.out}</pre></More>}
          <div className="end">
            {problem && <Banner tone="warn">{problem}</Banner>}
            {command.state === "proposed" && <Button full variant={command.removes ? "danger" : "primary"} disabled={talk.busy} onClick={() => void go(command.seq)}>{W.runGo}</Button>}
            {command.state !== "running" && <Button full onClick={() => { real.state.command = { ...command, state: "dropped" }; talk.tell(); }}>{command.state === "proposed" ? W.dropIt : W.close}</Button>}
          </div>
        </> : change?.coded ? <>
          <h1>{change.state === "proposed" ? `« ${change.request} »` : W.applied[change.state as keyof Words["applied"]]}</h1>
          {change.state === "proposed" && change.coded.risks.map((x, i) => <Badge key={i} tone="warn" icon={TriangleAlert}>{`${x.name} : ${W.risks[x.what]}`}</Badge>)}
          <div className="rows">{change.acts.map((a) => (
            <div className="act" key={a.id}>
              <div className="row2"><b>{a.name}</b><span>{`${W.what[a.what]}, ${a.state === "done" ? W.did[a.op!] : a.state === "failed" ? W.acts.failed : a.state === "now" ? W.acts.now : change.state === "failed" && a.op === "add" ? W.notMade : W.ops[a.op!]}`}</span></div>
              {change.state === "proposed" && a.fields!.length > 0 && <p>{a.fields!.join(", ")}</p>}
              {change.state === "proposed" && a.op === "replace" && <Badge tone="danger" icon={TriangleAlert}>{W.ops.replace}</Badge>}
            </div>))}</div>
          {change.coded.more.length > 0 && <More title={W.settings(change.coded.more.length)}><p>{change.coded.more.map((m) => `${m.name}, ${change.state === "done" ? W.did[m.op!] : W.ops[m.op!]}`).join(" ; ")}</p></More>}
          {change.state === "proposed" && <dl>{[[W.guess, price(change.coded.cost)], [W.understood, change.understood], [W.stays, change.stays], [W.assumed, change.assumed], [W.signIn, `${change.key}${change.root ? ` (${W.root})` : ""}, ${W.providers.aws} ${accounts.find((a) => a.id === change.account)?.name ?? ""}`]].map(([k, v]) => <div key={String(k)}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>}
          {change.state !== "proposed" && change.state !== "running" && left}
          {change.coded.trouble && <More title={W.printed}><p>{change.coded.trouble.slice(0, 3000)}</p></More>}
          {change.state === "done" && <p>{change.coded.same ? W.same : W.differs}</p>}
          {change.state !== "running" && change.state !== "proposed" && <><p>{W.codeAt(change.folder)}</p>{folder(change.folder.split("/"))}</>}
          <div className="end">
            {problem && <Banner tone="warn">{problem}</Banner>}
            {change.state === "proposed" ? <><Button full variant={change.acts.some((a) => a.op === "remove" || a.op === "replace") ? "danger" : "primary"} disabled={talk.busy} onClick={() => void agree(change)}>{W.apply(change.acts.length + change.coded.more.length, change.acts.length === 1 && change.acts[0]!.op === "add" ? change.acts[0]!.name : undefined)}</Button><Button full onClick={leave}>{W.dropIt}</Button></> : change.state !== "running" && <Button full onClick={leave}>{W.close}</Button>}
          </div>
        </> : change ? <>
          <h1>{change.state === "proposed" ? `« ${change.request} »` : W.changes[change.state as keyof Words["changes"]]}</h1>
          <div className="rows">{change.acts.map((a) => (
            <div className="act" key={a.id}>
              <div className="row2"><b>{a.name}</b><span>{change.state === "proposed" ? W.what[a.what] : W.acts[a.state]}</span></div>
              {a.state === "failed" && <p>{a.step === "copy" ? `${W.copyFailed} ` : ""}{a.trouble}</p>}
              {change.state === "proposed" && <p>{W.kept} : {a.keeps.map((k) => W.keeps[k]).join(", ") || W.none.toLowerCase()}. {W.lost} : {a.loses.map((k) => W.loses[k]).join(", ") || W.none.toLowerCase()}.{a.calls !== undefined && ` ${W.calls(a.calls)}.`}</p>}
              {change.state === "proposed" && a.from.length > 0 && <Badge tone="warn" icon={TriangleAlert}>{W.still(a.from.map((f) => d.seen.get(f)?.item.name ?? "?").join(", "))}</Badge>}
            </div>))}</div>
          {change.state === "proposed" && <dl>{[[W.understood, change.understood], [W.stays, change.stays], [W.assumed, change.assumed], [W.costGo, W.costText], [W.signIn, `${change.key}${change.root ? ` (${W.root})` : ""}, ${W.providers.aws} ${accounts.find((a) => a.id === change.acts[0]!.account)?.name ?? ""}`]].map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>}
          {change.state !== "proposed" && <><p>{W.where(change.folder)}</p>{change.state !== "running" && folder([])}</>}
          <div className="end">
            {problem && <Banner tone="warn">{problem}</Banner>}
            {change.state === "proposed" ? <><Button full variant="danger" disabled={talk.busy} onClick={() => void agree(change)}>{W.remove(names(change))}</Button><Button full onClick={leave}>{W.dropIt}</Button></> : change.state !== "running" && <Button full onClick={leave}>{W.close}</Button>}
          </div>
        </> : sketch && !pointed ? <>
          <h1>{sketch.title}</h1><p>{W.ideaNote}</p>
          <dl>{[[W.guess, price(sketch.cost)], [W.assumed, sketch.assumed]].map(([k, v]) => <div key={String(k)}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
          <div className="rows">{sketch.things.map((t) => <div className="act" key={t.name}><div className="row2"><b>{t.name}</b><span>{W.what[t.kind]}</span></div><p>{t.why}</p></div>)}</div>
          <div className="end"><Button full variant="primary" disabled={talk.busy} onClick={() => void talk.send(W.buildAsk, true)}>{W.build}</Button><Button full onClick={() => { real.state.sketch = undefined; talk.tell(); }}>{W.drops}</Button></div>
        </> : !accounts.length ? <>
          <h1>{W.first}</h1><p>{door?.text ?? W.readText}</p>{!door && <p>{W.privacy}</p>}
          <div className="end">{door ? door.go : <Button full variant="primary" disabled={talk.busy} onClick={() => void talk.send(W.askAll, true)}>{W.readAll}</Button>}</div>
        </> : <>
          <h1>{pointed ? pointed.title : accounts.some((a) => { const j = real.jobs.get(`${a.provider}/${a.id}`); return j && !j.over; }) ? W.underWay : checks ? W.check(checks) : accounts.some((a) => a.readAt) ? W.noCheck : W.empty}</h1>
          <p>{pointed ? pointed.text : W.noCost}</p>{!pointed && left}
          {!pointed && <div className="rows">{accounts.map((a) => (
            <div className="row3" key={`${a.provider}/${a.id}`}>
              <div><b>{W.providers[a.provider]} · {a.name}</b><small>{[when(a), W.things(a.reading.items.length), W.keys(a.keys ?? [a.key]), a.root && W.root].filter(Boolean).join(" · ")}</small>{a.trouble && <small> {W.failed}</small>}</div>
              <IconButton icon={RefreshCw} label={W.reread} side="top" disabled={!!real.jobs.get(`${a.provider}/${a.id}`) && !real.jobs.get(`${a.provider}/${a.id}`)!.over} onClick={() => reread(a)} />
            </div>))}</div>}
          {!pointed && lacks.length > 0 && <More title={`${W.lacks} (${lacks.length})`}><p>{lacks.slice(0, 40).join(" ; ")}</p></More>}
          <div className="end">
            {problem && <Banner tone="warn">{problem}</Banner>}
            {pointed && <Button full onClick={() => { real.state.shown = undefined; talk.tell(); }}>{W.back}</Button>}
            {!pointed && door?.go}
          </div>
        </>}
      </section>
      {aside}
    </main>
  );
}

/** The colours of the program around the page, or of the system. */
function useTheme(host: Host) {
  const [theme, set] = useState(() => host.look().theme);
  useEffect(() => { const look = () => set(host.look().theme); host.onchange = look; look(); }, [host]);
  return theme;
}
