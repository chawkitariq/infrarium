// The parts of the journey that are not the world: what is found at first, and the passage to code.
import { Check } from "lucide-react";
import { useEffect, useState } from "react";
import { Banner, Button, Choices, Figures, More, Panel, Steps } from "../src/ds";
import type { Thing } from "./data";
import { codeOf, EVERYWHERE, FOUND_HERE } from "./journey";

/** After the AI: what this computer can already reach. Everything is chosen, and nothing is read before the button. */
export function Found({ onRead, onZero }: { onRead(ids: string[]): void; onZero(): void }) {
  const [on, setOn] = useState(EVERYWHERE), n = on.length;
  return <>
    <div><h1 className="h-page">Retrouver ce que tu as déjà</h1><p className="muted">Ces accès sont sur ton ordinateur. Infrarium lit seulement, il ne change rien.</p></div>
    <div className="stack" style={{ gap: 8 }}>{FOUND_HERE.map((f) => { const has = on.includes(f.id); return <button key={f.id} type="button" role="checkbox" aria-checked={has} className="choice" onClick={() => setOn(has ? on.filter((x) => x !== f.id) : EVERYWHERE.filter((x) => x === f.id || on.includes(x)))}><span className="grow"><b>{f.name}</b><small>{f.text}</small></span>{has && <Check size={16} aria-hidden />}</button>; })}</div>
    <div className="stack" style={{ gap: 10 }}><Button variant="primary" size="lg" full disabled={!n} onClick={() => onRead(on)}>{n > 1 ? `Relier ces ${n} accès` : "Relier cet accès"}</Button><Button variant="ghost" full onClick={onZero}>Partir de zéro</Button></div>
  </>;
}

/** From direct to code. The proof comes before the button: nothing real is created, changed or removed. */
export function ConvertPanel({ name, list, formats, onDone, onClose }: { name: string; list: Thing[]; formats: string[]; onDone(format: string): void; onClose(): void }) {
  const [format, setFormat] = useState(formats[0]!), [at, setAt] = useState(0), n = list.length, base = list.find((t) => t.kind === "database");
  useEffect(() => { if (at > 2) return; const t = setTimeout(() => setAt(at + 1), 1100); return () => clearTimeout(t); }, [at, format]);
  return (
    <Panel title="Convertir en code" sub={`${name}, ${n} élément${n > 1 ? "s" : ""}`} onClose={onClose}
      footer={<Button variant="primary" size="lg" full disabled={at < 3} onClick={() => onDone(format)}>Passer en code</Button>}>
      <Choices label="Format" value={format} onChange={(f) => { setFormat(f); setAt(0); }} options={formats.map((f) => ({ value: f, label: f, hint: f === "OpenTofu" ? "Pour tous les fournisseurs, et lisible par Terraform" : `Le format du fournisseur, pour ${f === "Bicep" ? "Azure" : "AWS"} seulement` }))} />
      {at < 3 ? <Steps steps={["Lire ce qui existe", "Écrire le code", "Comparer le code au réel"].map((title, i) => ({ id: title, title, state: i < at ? "done" : i === at ? "now" : "todo" }))} />
        : <><Banner tone="ok" icon={Check}><b>Rien de réel ne change.</b> Le code correspond à l’existant.</Banner>
          <Figures rows={[["Passe en code", n], ["Créé", 0], ["Modifié", 0], ["Supprimé", 0]]} />
          {base && <p className="muted small">Le mot de passe de {base.name} n’est pas lu : il restera à fournir.</p>}
          <More title="Voir le code"><pre className="code box">{codeOf(list, format)}</pre></More></>}
    </Panel>
  );
}
