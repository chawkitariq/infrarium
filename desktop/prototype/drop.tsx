// Adding to the world: the list, the short form, and what is held when a row is pulled into the world.
import { ArrowLeft, Check, FileCode2, MessageCircle, Pencil, ShieldAlert, Terminal, X } from "lucide-react";
import { useMemo, useState, type MouseEvent, type PointerEvent as Press } from "react";
import { Avatar, Badge, Banner, Button, Field, IconButton, Input, Line, More, Panel, Search, Segmented, Select, Switch } from "../src/ds";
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
    <p data-no={drag.over === undefined || !!no || undefined}>{drag.over === undefined ? "Dépose-le dans ton monde" : no ? <>{name && <b>{name}</b>}{no}</> : <><b>Dans {name}</b>{near.length ? `Relié à ${near.join(", ")}` : "Relié à rien pour l’instant"}</>}</p></div>;
}

type Lift = (e: Press, k: ShapeKind, have?: Found) => void;
/** What can be added, as a list. A click opens the short form. A row can also be pulled into the world. */
export function AddPanel({ things, theme, onLift, onPut, onAsk, onOther, onClose }: { things: Thing[]; theme: string; onLift: Lift; onPut(k: ShapeKind, have?: Found): void; onAsk(): void; onOther(t: string): void; onClose(): void }) {
  const [q, setQ] = useState(""), [ssh, setSsh] = useState(false);
  // The pointer lifts, and chooses when it did not move. The keyboard only chooses.
  const row = (key: string, k: ShapeKind, title: string, text: string, have?: Found) => <button key={key} type="button" className="line held" title="Clique, ou glisse dans le monde" onPointerDown={(e) => onLift(e, k, have)} onClick={(e: MouseEvent) => { if (!e.detail) onPut(k, have); }}><Model kind={k} theme={theme} /><span className="grow"><b>{title}</b><small>{text}</small></span></button>;
  if (ssh) return <Panel title="Un serveur par SSH" sub="Rien ne change dessus." onClose={onClose} onBack={<Back onClick={() => setSsh(false)} />}><div className="pick">{FOUND.filter((f) => !things.some((t) => t.name === f.name)).map((f) => row(f.id, f.kind, f.name, f.from, f))}</div></Panel>;
  const list = (["server", "app", "database", "storage", "balancer", "firewall"] as ShapeKind[]).filter((x) => `${KINDS[x].name} ${KINDS[x].text}`.toLowerCase().includes(q.trim().toLowerCase()));
  return (
    <Panel title="Ajouter" onClose={onClose}>
      <Search label="Que veux-tu ajouter ?" value={q} onChange={(e) => setQ(e.target.value)} autoFocus />
      {!q && <Line start={<span className="mark agent"><MessageCircle aria-hidden /></span>} title="Décrire ton besoin à l’agent" text="Il propose, tu vois l’effet, tu décides" onClick={onAsk} />}
      <div><h3 className="h-section">Créer</h3><div className="pick">{list.map((k) => row(k, k, KINDS[k].name, KINDS[k].text))}</div>{!list.length && <p className="muted">Rien de ce nom. Décris-le plutôt à l’agent.</p>}</div>
      {!q && <div><h3 className="h-section">Montrer ce qui existe déjà</h3>
        <Line start={<FileCode2 aria-hidden />} title="Importer du code" text="OpenTofu ou Terraform, en lecture seule" onClick={() => onOther("Importer du code")} />
        <Line start={<Terminal aria-hidden />} title="Un serveur par SSH" text="Depuis ta configuration" onClick={() => setSsh(true)} />
        <Line start={<Pencil aria-hidden />} title="Déclarer à la main" text="Un lieu, une salle, un équipement" onClick={() => onOther("Déclarer à la main")} /></div>}
    </Panel>
  );
}
const Back = ({ onClick }: { onClick(): void }) => <button type="button" className="link small muted row" onClick={onClick}><ArrowLeft aria-hidden size={14} />Ajouter</button>;

/** The short form. The agent's links hold in one line, and show in the world. Their reasons and switches are folded. */
export function FitPanel({ fit: f, design: d, theme, helper, stopped, things, nameOf, onFit, onReady, onBack, onClose }: { fit: Fit; design: Design; theme: string; helper?: Agent; stopped: boolean; things: Thing[]; nameOf(id: string): string; onFit(f: Fit): void; onReady(): void; onBack(): void; onClose(): void }) {
  const alone = f.at === -2, done = alone || f.at >= d.wires.length, taken = !d.name.trim() || things.some((t) => t.name.toLowerCase() === d.name.trim().toLowerCase()), refused = d.open && d.data;
  const options = useMemo(() => { const out: { value: string; label: string; depth: number }[] = [], walk = (p: string, n: number) => PLACES.filter((x) => x.parent === p).forEach((x) => { if (!canDrop(x.id, f.have)) out.push({ value: x.id, label: x.name, depth: n }); walk(x.id, n + 1); }); walk("", 0); return out; }, [f.have]);
  const found = d.wires.slice(0, Math.max(0, f.at)), linked = [...found, ...f.extra].flatMap((w) => [w.from, w.to]), others = things.filter((t) => !linked.includes(t.id) && t.id !== "net");
  const far = (w: { from: string; to: string }) => nameOf(w.from === f.id ? w.to : w.from), kept = [...found.filter((w) => !f.off.includes(w.from + w.to)), ...f.extra].map(far).filter((n) => n !== "Internet");
  const names = kept.length > 1 ? `${kept.slice(0, -1).join(", ")} et ${kept.at(-1)}` : kept[0], again = { off: [], at: alone ? -2 : 0 };
  return (
    <Panel title={KINDS[f.kind].name} sub={f.have ? f.have.from : KINDS[f.kind].text} start={<Model kind={f.kind} theme={theme} size={48} />} onClose={onClose} onBack={<Back onClick={onBack} />}
      footer={<><div className="row"><span className="grow muted">Coût estimé</span><b>{f.have ? "Inchangé" : `+${d.cost ?? 0} € par mois`}</b></div><Button variant="primary" size="lg" full disabled={taken || !done || refused} onClick={onReady}>Voir ce qui va changer</Button></>}>
      <Field label="Où">{(p) => <Select id={p.id} label="Où" value={d.place} options={options} onChange={(place) => onFit({ ...f, ...again, place, use: undefined })} />}</Field>
      <Field label="Nom" error={taken ? "Choisis un nom qui n’est pas déjà pris." : undefined}>{(p) => <Input {...p} value={d.name} onChange={(e) => onFit({ ...f, name: e.target.value })} />}</Field>
      {!f.have && KINDS[f.kind].cost![0] !== KINDS[f.kind].cost![2] && <div className="field"><span className="label">Taille</span><Segmented full label="Taille" value={String(f.size)} options={SIZES} onChange={(v) => onFit({ ...f, size: Number(v) })} /></div>}
      {!f.have && f.kind !== "balancer" && f.kind !== "firewall" && <Switch label="Ouvert à Internet" checked={d.open} onChange={(open) => onFit({ ...f, ...again, open })} />}
      {refused && <Banner tone="danger" icon={ShieldAlert}>Ta règle interdit d’ouvrir des données à Internet.</Banner>}
      <div className="stack" style={{ gap: 6 }}>
        <div className="row" aria-live="polite">{helper && !alone && <Avatar name={helper.name} busy={!done && !stopped} />}<span>{stopped && !done ? "L’agent est en pause" : names ? <>{alone ? "Relié" : "L’agent le relie"} à <b>{names}</b></> : done ? "Relié à rien pour l’instant" : "L’agent cherche à quoi le relier"}</span></div>
        {done && <More title="Ajuster"><div className="stack" style={{ padding: "8px 0" }}>
          {!alone && d.ask && <Field label={d.ask.text}>{(p) => <Select id={p.id} label={d.ask!.text} value={d.ask!.value} options={d.ask!.options} onChange={(use) => onFit({ ...f, ...again, use })} />}</Field>}
          {found.map((w) => w.seen ? <div key={w.from + w.to} className="wire"><span className="grow"><b>{w.title}</b></span><Badge icon={Check}>Déjà là</Badge></div>
            : <Switch key={w.from + w.to} label={w.title} hint={w.why} checked={!f.off.includes(w.from + w.to)} onChange={(on) => onFit({ ...f, off: on ? f.off.filter((o) => o !== w.from + w.to) : [...f.off, w.from + w.to] })} />)}
          {f.extra.map((w) => <div key={w.from + w.to} className="wire"><span className="grow"><b>{w.from === f.id ? `Peut joindre ${far(w)}` : `${far(w)} peut le joindre`}</b></span><IconButton size="sm" icon={X} label={`Retirer le lien avec ${far(w)}`} onClick={() => onFit({ ...f, extra: f.extra.filter((x) => x !== w) })} /></div>)}
          {!!others.length && <Select label="Relier à autre chose" value="" options={[{ value: "", label: "Relier à autre chose" }, ...others.map((t) => ({ value: t.id, label: `${t.name}, ${nameOf(t.place)}` }))]} onChange={(o) => o && onFit({ ...f, extra: [...f.extra, d.data ? { from: o, to: f.id } : { from: f.id, to: o }] })} />}
        </div></More>}
      </div>
    </Panel>
  );
}
