// Putting a resource into the world: the palette, what is held, and the panel where it gets connected.
import { Bot, Building2, Check, FileCode2, MessageCircle, Terminal, X } from "lucide-react";
import { useMemo, useState, type MouseEvent, type PointerEvent as Press } from "react";
import { Avatar, Badge, Banner, Button, Choices, Field, IconButton, Input, Line, Panel, Segmented, Select, Switch } from "../src/ds";
import { Model } from "../src/ds/world/Model";
import type { ShapeKind } from "../src/ds/world/shapes";
import { KINDS, places as PLACES, type Agent, type Thing } from "./data";
import { canDrop, FOUND, type Design, type Fit, type Found } from "./fit";

const SIZES = [{ value: "0", label: "Petit" }, { value: "1", label: "Moyen" }, { value: "2", label: "Grand" }];
export interface Drag { kind: ShapeKind; have?: Found; x: number; y: number; /** The place under it, "" between places, nothing outside the world */ over?: string }

/** What is held, and what would happen if it were let go here. */
export function Ghost({ drag, name, near, theme }: { drag: Drag; name: string; near: string[]; theme: string }) {
  const no = drag.over === undefined ? undefined : canDrop(drag.over, drag.have);
  return <div className="carried" style={{ transform: `translate(${drag.x}px, ${drag.y}px)` }}><Model kind={drag.kind} theme={theme} size={72} />
    <p data-no={drag.over === undefined || !!no || undefined}>{drag.over === undefined ? "Dépose-le dans ton monde" : no ? <>{name && <b>{name}</b>}{no}</> : <><b>Dans {name}</b>{near.length ? `Se branchera à ${near.join(", ")}` : "Rien à brancher ici"}</>}</p></div>;
}

export function AddPanel({ things, theme, where, helper, onLift, onPut, onAsk, onOther, onClose }: { things: Thing[]; theme: string; where: string; helper?: Agent; onLift(e: Press, k: ShapeKind, have?: Found): void; onPut(k: ShapeKind, have?: Found): void; onAsk(): void; onOther(t: string): void; onClose(): void }) {
  const [tab, setTab] = useState("new");
  // The pointer lifts, and puts here when it did not move. The keyboard only puts here.
  const hold = (k: ShapeKind, have?: Found) => ({ onPointerDown: (e: Press) => onLift(e, k, have), onClick: (e: MouseEvent) => { if (!e.detail) onPut(k, have); } });
  return (
    <Panel title="Ajouter" sub={`Glisse un élément dans ton monde, ou clique pour le poser ${where ? `dans ${where}` : "au bon endroit"}.`} onClose={onClose}>
      <Segmented full label="Quoi" value={tab} onChange={setTab} options={[{ value: "new", label: "Créer" }, { value: "have", label: "J’ai déjà" }]} />
      {tab === "new" ? <div className="tiles">{(["server", "app", "database", "storage", "balancer", "firewall"] as ShapeKind[]).map((k) => <button key={k} type="button" className="tile" title={KINDS[k].text} {...hold(k)}><Model kind={k} theme={theme} size={64} />{KINDS[k].name}</button>)}</div>
        : <><div><h3 className="h-section">Trouvé, pas encore dans ton monde</h3>{FOUND.filter((f) => !things.some((t) => t.name === f.name)).map((f) => <button key={f.id} type="button" className="line held" {...hold(f.kind, f)}><Model kind={f.kind} theme={theme} /><span className="grow"><b>{f.name}</b><small>{f.from}</small></span></button>)}</div>
          <div><h3 className="h-section">Chercher ailleurs</h3>{([["Un serveur par SSH", Terminal], ["Importer du code", FileCode2], ["Déclarer à la main", Building2]] as const).map(([t, I]) => <Line key={t} start={<I aria-hidden />} title={t} onClick={() => onOther(t)} />)}</div></>}
      <p className="muted small">{helper ? "L’agent le branche à ce qui existe déjà, sous tes yeux. Tu ajustes, puis tu décides." : "L’agent n’est pas activé : tu feras les branchements toi-même."}</p>
      <Line start={<span className="mark agent"><MessageCircle aria-hidden /></span>} title="Décrire plutôt ton besoin" text="L’agent choisit les éléments pour toi" onClick={onAsk} />
    </Panel>
  );
}

/** What was dropped, being connected. Everything here can be changed, and shows at once in the world. */
export function FitPanel({ fit: f, design: d, theme, helper, stopped, things, nameOf, onFit, onReady, onConnect, onClose }: { fit: Fit; design: Design; theme: string; helper?: Agent; stopped: boolean; things: Thing[]; nameOf(id: string): string; onFit(f: Fit): void; onReady(): void; onConnect(): void; onClose(): void }) {
  const alone = f.at === -2, done = f.at >= d.wires.length, taken = !d.name.trim() || things.some((t) => t.name.toLowerCase() === d.name.trim().toLowerCase());
  const options = useMemo(() => { const out: { value: string; label: string; depth: number }[] = [], walk = (p: string, n: number) => PLACES.filter((x) => x.parent === p).forEach((x) => { if (!canDrop(x.id, f.have)) out.push({ value: x.id, label: x.name, depth: n }); walk(x.id, n + 1); }); walk("", 0); return out; }, [f.have]);
  const found = d.wires.slice(0, Math.max(0, f.at)), linked = [...found, ...f.extra].flatMap((w) => [w.from, w.to]), others = things.filter((t) => !linked.includes(t.id) && t.id !== "net");
  return (
    <Panel title={d.name || KINDS[f.kind].name} sub={`${KINDS[f.kind].name}${f.have ? ", déjà à toi" : ""} · ${nameOf(d.place)}`} start={<Model kind={f.kind} theme={theme} size={48} />} onClose={onClose}
      footer={<><div className="row"><span className="grow muted">Coût</span><b>{f.have ? "Inchangé" : `≈ +${d.cost ?? 0} € par mois`}</b></div><Button variant="primary" size="lg" full disabled={taken || (!alone && !done)} onClick={onReady}>Voir ce qui va changer</Button></>}>
      {alone && <Banner icon={Bot} action={<Button size="sm" onClick={onConnect}>Activer</Button>}>L’agent d’Infrarium ferait les branchements pour toi. Sans lui, fais-les ici.</Banner>}
      {f.at === -1 && <div className="stack"><div className="row"><Avatar name={helper?.name ?? "Agent"} busy={!stopped} /><span>{stopped ? "En pause" : `Lit ${d.reads}`}</span></div><span className="skeleton" /><span className="skeleton" style={{ width: "70%" }} /></div>}
      {f.at >= 0 && d.moved && <p>{d.moved}</p>}
      {f.at >= 0 && d.ask && <div className="stack" style={{ gap: 8 }}><h3 className="h-section">{d.ask.text}</h3><Choices label={d.ask.text} value={d.ask.value} options={d.ask.options.map((o, i) => ({ ...o, end: !i && !f.use ? <Badge tone="agent">Supposé</Badge> : undefined }))} onChange={(use) => onFit({ ...f, use, off: [], at: 0 })} /></div>}
      {(f.at >= 0 || alone) && <div className="stack" style={{ gap: 10 }}><h3 className="h-section">Branchements</h3>
        {found.map((w) => w.seen ? <div key={w.from + w.to} className="wire"><span className="grow"><b>{w.title}</b><small>{w.why}</small></span><Badge icon={Check}>Déjà là</Badge></div>
          : <Switch key={w.from + w.to} label={w.title} hint={w.why} checked={!f.off.includes(w.from + w.to)} onChange={(on) => onFit({ ...f, off: on ? f.off.filter((o) => o !== w.from + w.to) : [...f.off, w.from + w.to] })} />)}
        {f.extra.map((w) => { const o = w.from === f.id ? w.to : w.from; return <div key={o} className="wire"><span className="grow"><b>{w.from === f.id ? `Peut joindre ${nameOf(o)}` : `${nameOf(o)} peut le joindre`}</b><small>Ajouté par toi</small></span><IconButton size="sm" icon={X} label={`Retirer le lien avec ${nameOf(o)}`} onClick={() => onFit({ ...f, extra: f.extra.filter((x) => x !== w) })} /></div>; })}
        {f.at >= 0 && !done && <span className="skeleton" />}
        {(done || alone) && !found.length && !f.extra.length && <p className="muted">Aucun pour l’instant. Il reste isolé.</p>}
        {(done || alone) && !!others.length && <Select label="Relier à autre chose" value="" options={[{ value: "", label: "Relier à autre chose" }, ...others.map((t) => ({ value: t.id, label: `${t.name}, ${nameOf(t.place)}` }))]} onChange={(o) => o && onFit({ ...f, extra: [...f.extra, d.data ? { from: o, to: f.id } : { from: f.id, to: o }] })} />}</div>}
      {done && <div><h3 className="h-section">Choisi pour toi</h3>{d.choices.map(([t, v, why]) => <div key={t} className="wire"><span className="grow"><b>{t}</b><small>{why}</small></span><span style={{ textAlign: "right" }}>{v}</span></div>)}</div>}
      {(done || alone) && <>
        {!f.have && KINDS[f.kind].cost![0] !== KINDS[f.kind].cost![2] && <div className="field"><span className="label">Taille</span><Segmented full label="Taille" value={String(f.size)} options={SIZES} onChange={(v) => onFit({ ...f, size: Number(v) })} /></div>}
        <Field label="Nom" error={taken ? "Choisis un nom qui n’est pas déjà pris." : undefined}>{(p) => <Input {...p} value={d.name} onChange={(e) => onFit({ ...f, name: e.target.value })} />}</Field>
        <Field label="Où">{(p) => <Select id={p.id} label="Où" value={d.place} options={options} onChange={(place) => onFit({ ...f, place, use: undefined, off: [], at: alone ? -2 : 0 })} />}</Field></>}
    </Panel>
  );
}
