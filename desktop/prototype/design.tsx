import "@fontsource-variable/inter/wght.css";
import "../src/ds/tokens.css";
import "../src/ds/ds.css";
import "./design.css";
import { ArrowLeftRight, Bot, Box, Boxes, Check, Cloud, Copy, Ellipsis, Eye as EyeIcon, Globe, Maximize, Network, Pencil, Plus, RotateCw, Server, SquareStack, Trash2, TriangleAlert } from "lucide-react";
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { Avatar, Badge, Banner, Breadcrumb, Button, Checkbox, Choices, CommandPalette, Dialog, Empty, Facts, Field, Figures, IconButton, Input, Kbd, Line, Menu, More, NavItem, Panel, Progress, Providers, Search, Segmented, Select, Steps, Switch, Tabs, toasts, Tree } from "../src/ds";
import type { WLink, WPlace, WThing } from "../src/ds/world/layout";
import { SHAPES } from "../src/ds/world/shapes";
import { Model } from "../src/ds/world/Model";
import { World, type Eye } from "../src/ds/world/World";
import { sayIn } from "../src/ds/words";
import { KINDS } from "./data";

const PARTS = [["principes", "Principes"], ["couleurs", "Couleurs"], ["mesures", "Texte et mesures"], ["actions", "Actions"], ["saisie", "Saisie"], ["information", "Information"], ["navigation", "Navigation"], ["monde", "Monde 3D"], ["ecrans", "Composer un écran"], ["mots", "Les mots"], ["acces", "Accessibilité"], ["code", "Dans le code"]] as const;
const Part = ({ id, title, text, children }: { id: string; title: string; text?: ReactNode; children: ReactNode }) => <section id={id} className="part"><header><h2 className="h-page">{title}</h2>{text && <p className="muted">{text}</p>}</header>{children}</section>;
const Show = ({ name, use, children, col }: { name: string; use: ReactNode; children: ReactNode; col?: boolean }) => <div className="show"><div className="about"><h3 className="h-section">{name}</h3><p className="muted small">{use}</p></div><div className={col ? "demo col" : "demo"}>{children}</div></div>;

const COLORS: [string, [string, string][]][] = [
  ["Surfaces", [["--bg", "Le fond, le menu"], ["--surface", "La page, un panneau"], ["--raised", "Ce qui flotte"], ["--sunken", "Un creux, du code"]]],
  ["Texte et traits", [["--ink", "Texte, action principale, sélection"], ["--ink-2", "Texte secondaire"], ["--ink-3", "Repères, légendes"], ["--line", "Séparation"], ["--line-strong", "Bord d’un champ"]]],
  ["Sens", [["--agent", "Un agent, une simulation"], ["--warn", "Demande ton attention"], ["--danger", "Détruit ou expose"], ["--ok", "Vérifié"]]],
  ["Monde", [["--w-ground", "Le sol"], ["--w-plate-0", "Un lieu"], ["--w-plate-1", "Un lieu dans un lieu"], ["--w-body", "Un objet"], ["--w-detail", "Ses détails"], ["--w-data", "Ses signes"], ["--w-link", "Une liaison"]]],
];
const PAIRS = [["--ink", "--surface"], ["--ink-2", "--surface"], ["--ink-3", "--bg"], ["--on-ink", "--ink"], ["--agent", "--agent-soft"], ["--on-agent", "--agent"], ["--warn", "--warn-soft"], ["--danger", "--danger-soft"], ["--ok", "--ok-soft"]] as const;

function rgb(v: string) {
  const i = document.createElement("i"), c = document.createElement("canvas").getContext("2d")!;
  i.style.color = `var(${v})`; document.body.append(i); c.fillStyle = getComputedStyle(i).color; i.remove(); c.fillRect(0, 0, 1, 1);
  return [...c.getImageData(0, 0, 1, 1).data].slice(0, 3);
}
const light = (c: number[]) => { const [r, g, b] = c.map((v) => { const s = v / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; }) as [number, number, number]; return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
const contrast = (a: string, b: string) => { const [x, y] = [light(rgb(a)), light(rgb(b))].sort((p, q) => q - p) as [number, number]; return (x + 0.05) / (y + 0.05); };

const wp: WPlace[] = [{ id: "a", name: "Un lieu", parent: "" }, { id: "b", name: "Un lieu dedans", parent: "a" }];
const wt: WThing[] = [{ id: "1", name: "Normal", kind: "balancer", place: "a" }, { id: "2", name: "À voir", kind: "server", place: "b", tone: "warn" }, { id: "3", name: "Nouveau", kind: "server", place: "b", change: "add" }, { id: "4", name: "Supprimé", kind: "server", place: "b", change: "remove" }, { id: "5", name: "Données", kind: "database", place: "b" }];
const wl: WLink[] = [{ from: "1", to: "2" }, { from: "1", to: "3", tone: "agent" }, { from: "2", to: "5" }, { from: "3", to: "5", tone: "agent" }, { from: "4", to: "5" }];

function Page() {
  const [theme, setTheme] = useState(() => document.documentElement.dataset.theme ?? (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light"));
  const [at, setAt] = useState("principes"), [dialog, setDialog] = useState(false), [palette, setPalette] = useState(false);
  const [on, setOn] = useState(true), [box, setBox] = useState(true), [seg, setSeg] = useState("3d"), [sel, setSel] = useState("par"), [pick, setPick] = useState<string>("a"), [node, setNode] = useState("ca"), [level, setLevel] = useState("b"), [thing, setThing] = useState<string>(), [flat, setFlat] = useState("3d");
  const eye = useRef<Eye>(null);
  useLayoutEffect(() => { document.documentElement.dataset.theme = theme; }, [theme]);
  const ratios = useMemo(() => { document.documentElement.dataset.theme = theme; return PAIRS.map(([a, b]) => [a, b, contrast(a, b)] as const); }, [theme]);
  useEffect(() => { const o = new IntersectionObserver((l) => { const v = l.find((e) => e.isIntersecting); if (v) setAt(v.target.id); }, { rootMargin: "-10% 0px -75% 0px" }); document.querySelectorAll(".part").forEach((p) => o.observe(p)); return () => o.disconnect(); }, []);
  const nothing = () => {};
  return (
    <div className="book">
      <aside><div className="brand"><Boxes aria-hidden />Infrarium</div><p className="muted small" style={{ padding: "0 9px 12px" }}>Design system, version 1</p>
        <nav aria-label="Sommaire">{PARTS.map(([id, l]) => <a key={id} href={`#${id}`} aria-current={at === id ? "true" : undefined}>{l}</a>)}</nav>
        <div style={{ padding: "16px 9px" }}><Segmented label="Thème" value={theme} onChange={setTheme} options={[{ value: "light", label: "Clair" }, { value: "dark", label: "Sombre" }]} /></div></aside>
      <main>
        <Part id="principes" title="Principes" text="Six règles qui tranchent quand on hésite.">
          <ol className="rules">
            <li><b>Une chose à la fois.</b> Le monde nomme seulement le niveau où l’on est. Le détail arrive quand on touche un élément.</li>
            <li><b>Voir avant d’accepter.</b> Tout changement se montre dans le monde, puis en mots. Jamais en mots seulement.</li>
            <li><b>L’agent d’abord.</b> On crée et on change en le demandant, depuis le lieu ou l’élément regardé. Le formulaire vient en second.</li>
            <li><b>Rien de plus sans rien de moins.</b> Ce qu’on ajoute à un écran remplace ou replie autre chose. Un panneau tient en 90 mots, un formulaire en 5 questions, sans défiler.</li>
            <li><b>Toujours savoir qui fait quoi.</b> Le nom de l’agent accompagne chaque action, là où elle a lieu.</li>
            <li><b>Le normal se tait.</b> Seul ce qui demande ton attention prend une couleur.</li>
          </ol>
        </Part>

        <Part id="couleurs" title="Couleurs" text="Un nom dit à quoi sert la couleur, jamais son apparence. Chaque nom a une valeur claire et une valeur sombre.">
          {COLORS.map(([g, l]) => <div key={g} className="stack"><h3 className="h-section">{g}</h3><div className="swatches">{l.map(([v, t]) => <div key={v}><i style={{ background: `var(${v})` }} /><b>{t}</b><span className="code">{v}</span></div>)}</div></div>)}
          <Banner icon={TriangleAlert}>Une couleur de sens ne vient jamais seule. Elle porte toujours un mot, un signe ou un motif.</Banner>
        </Part>

        <Part id="mesures" title="Texte et mesures" text="Une seule police, Inter. Les espaces vont de 4 en 4.">
          <div className="types">{[["--t-2xl", "Titre de page", 700], ["--t-xl", "Titre de panneau", 650], ["--t-lg", "Marque, chiffre important", 600], ["--t-md", "Texte courant et boutons", 450], ["--t-sm", "Précision, légende", 450]].map(([v, t, w]) => <div key={v}><span style={{ fontSize: `var(${v})`, fontWeight: w }}>{t}</span><span className="code muted">{v}</span></div>)}</div>
          <div className="spaces">{["--s1", "--s2", "--s3", "--s4", "--s5", "--s6", "--s8", "--s10"].map((s) => <div key={s}><i style={{ width: `var(${s})`, height: `var(${s})` }} /><span className="code">{s}</span></div>)}</div>
          <Facts rows={[["Hauteur d’une commande", "28, 34 ou 42 pixels"], ["Arrondis", "5 petit, 7 commande, 11 bloc"], ["Ombres", "Seulement pour ce qui flotte"], ["Mouvement", "120 ms au toucher, 220 ms pour apparaître, moins d’une seconde pour voler dans le monde"]]} />
        </Part>

        <Part id="actions" title="Actions" text="Une seule action principale par écran ou par panneau.">
          <Show name="Bouton" use={<>Principal pour ce qu’on attend de toi. Secondaire pour le reste. Discret dans une barre. Agent pour parler à un agent.</>}><Button variant="primary" icon={Plus}>Ajouter</Button><Button icon={Pencil}>Modifier</Button><Button variant="ghost">Annuler</Button><Button variant="agent">Envoyer</Button><Button variant="danger" icon={Trash2}>Supprimer</Button></Show>
          <Show name="Ses états" use="Repos, désactivé, en cours. Survol, appui et clavier s’essaient ici."><Button>Repos</Button><Button disabled>Désactivé</Button><Button variant="primary" disabled>Désactivé</Button><Button variant="primary" busy>En cours</Button><Button size="sm">Petit</Button><Button size="lg" variant="primary">Grand</Button></Show>
          <Show name="Bouton icône" use="Toujours un nom et, si elle existe, sa touche. Passe dessus pour les voir."><IconButton icon={Maximize} label="Recadrer" keys="0" /><IconButton icon={RotateCw} label="Tourner à droite" keys="E" /><IconButton icon={Trash2} label="Supprimer" disabled /></Show>
          <Show name="Menu" use="Pour les actions rares. L’action qui supprime est en dernier, en rouge."><Menu trigger={<Button icon={Ellipsis}>Plus</Button>} items={[{ label: "Copier le nom", icon: Copy, onSelect: nothing }, { label: "Montrer dans le monde", icon: EyeIcon, on: true, onSelect: nothing }, "line", { label: "Supprimer", icon: Trash2, danger: true, onSelect: nothing }]} /></Show>
        </Part>

        <Part id="saisie" title="Saisie" text="Un nom visible au-dessus, une aide seulement si elle évite une erreur.">
          <Show name="Champ" use="L’erreur dit ce qui ne va pas, sous le champ." col><Field label="Nom" hint="Tu pourras le changer.">{(p) => <Input {...p} placeholder="Par exemple, Réservations" />}</Field><Field label="Nom" error="Ce nom est déjà pris.">{(p) => <Input {...p} defaultValue="Web 1" />}</Field><Field label="Clé">{(p) => <Input {...p} disabled placeholder="Désactivé" />}</Field></Show>
          <Show name="Recherche et liste" use="La liste garde la cascade des lieux." col><Search label="Que veux-tu ajouter ?" /><Select label="Où" value={sel} onChange={setSel} options={[{ value: "ca", label: "Cloud A" }, { value: "par", label: "Région Paris", depth: 1 }, { value: "pri", label: "Réseau privé", depth: 2 }, { value: "vps", label: "Hébergeur VPS" }]} /></Show>
          <Show name="Choisir une vue" use="Deux à quatre choix courts, tous visibles."><Segmented label="Vue" value={seg} onChange={setSeg} options={[{ value: "3d", label: "3D" }, { value: "2d", label: "2D" }, { value: "list", label: "Liste" }]} /></Show>
          <Show name="Choisir une option" use="Quand chaque choix demande une explication." col><Choices label="Agent" value={pick} onChange={setPick} options={[{ value: "a", label: "Un programme que j’ai déjà", hint: "Claude Code, Codex ou un autre" }, { value: "b", label: "Un modèle, avec ma clé", hint: "Celui que tu veux" }]} /></Show>
          <Show name="Interrupteur et case" use="L’interrupteur agit tout de suite. L’option risquée est éteinte au départ." col><Switch label="Ouvert à Internet" hint="Tout le monde pourra l’atteindre." checked={on} onChange={setOn} /><Checkbox label="Me prévenir quand une décision m’attend" checked={box} onChange={setBox} /></Show>
        </Part>

        <Part id="information" title="Information">
          <Show name="Étiquette" use="Un état en un mot, avec son signe."><Badge>Neutre</Badge><Badge tone="ok" icon={Check}>Vérifié</Badge><Badge tone="agent" icon={Bot}>En cours</Badge><Badge tone="warn" icon={TriangleAlert}>À décider</Badge><Badge tone="danger" icon={Globe}>Exposé</Badge></Show>
          <Show name="Qui" use="Carré pour un agent, rond pour une personne. Le point bleu veut dire au travail. Aucune marque n’est utilisée."><Avatar name="Claude Code" /><Avatar name="Codex" busy /><Avatar name="Agent d’Infrarium" busy={false} /><Avatar name="Sara" person /><Avatar large name="Codex" busy /></Show>
          <Show name="Bandeau" use="Une phrase, en haut de ce qu’elle concerne." col><Banner icon={EyeIcon}>Une information.</Banner><Banner tone="agent" icon={EyeIcon}><b>Simulation.</b> Rien n’est créé.</Banner><Banner tone="warn" icon={TriangleAlert}>Pas lu depuis hier à 18 h.</Banner><Banner tone="danger" icon={TriangleAlert}>Ce changement efface des données.</Banner></Show>
          <Show name="Ligne" use="L’élément de toutes les listes : qui ou quoi, une précision, un état." col><Line start={<Avatar name="Codex" busy />} title="Préparer la boutique pour samedi" text="Codex · il y a 6 min" end={<Badge tone="warn" icon={TriangleAlert}>À décider</Badge>} /></Show>
          <Show name="Faits et chiffres" use="Quatre chiffres au plus, toujours les mêmes, dans le même ordre." col><Facts rows={[["État", "Fonctionne"], ["Coût", "≈ 16 € par mois"]]} /><Figures rows={[["Coût estimé", "+16 € par mois"], ["Accès", "Aucun nouveau"], ["Données", "Aucune touchée"], ["Retour possible", "Oui"]]} /><More title="Détails techniques"><Facts rows={[["Source", <span key="s" className="code">boutique/main.tf</span>]]} /></More></Show>
          <Show name="Étapes et avancement" use="Fait, en cours, à venir. Le numéro est le même dans le monde." col><Steps steps={[{ id: "1", title: "Créer le serveur", text: "Réseau privé", state: "done" }, { id: "2", title: "Lui envoyer des visiteurs", text: "Par le répartiteur", state: "now" }, { id: "3", title: "Vérifier la réponse", state: "todo" }]} /><Progress label="Avancement" value={0.5} /></Show>
          <Show name="Rien, attente, message" use="Un écran vide propose toujours une suite. Le message disparaît seul et ne porte jamais une décision." col><Empty icon={Box} title="Rien ici pour l’instant" text="Ajoute un élément, ou importe ton code." action={<Button icon={Plus}>Ajouter</Button>} /><span className="skeleton" /><Button onClick={() => toasts.add({ title: "Terminé", description: "Vérifié à l’instant." })}>Montrer un message</Button></Show>
        </Part>

        <Part id="navigation" title="Navigation" text="Trois façons d’aller partout : le monde, l’arbre des lieux, la recherche.">
          <Show name="Menu" use="Quatre entrées, toujours les mêmes. Un nombre seulement si tu dois décider." col><NavItem icon={Box} label="Monde" here onClick={nothing} /><NavItem icon={ArrowLeftRight} label="Changements" count={1} countLabel=", 1 à décider" onClick={nothing} /></Show>
          <Show name="Arbre et chemin" use="L’un montre tout, l’autre où l’on est. Le dernier mot du chemin ouvre les voisins." col><Tree label="Exemple" here={node} path={["", "ca"]} onGo={setNode} nodes={[{ id: "", label: "Tout", icon: SquareStack, children: [{ id: "ca", label: "Cloud A", icon: Cloud, children: [{ id: "n", label: "Réseau privé", icon: Network, children: [] }] }, { id: "vps", label: "Hébergeur VPS", icon: Server, alert: "Pas lu depuis hier", children: [] }] }]} /><Breadcrumb onGo={setNode} path={[{ id: "", label: "Tout" }, { id: "ca", label: "Cloud A", near: [{ id: "ca", label: "Cloud A" }, { id: "vps", label: "Hébergeur VPS" }] }]} /></Show>
          <Show name="Onglets" use="Deux ou trois faces d’un même objet." col><Tabs label="Exemple" tabs={[{ id: "a", label: "Résumé", body: <p>L’essentiel en une phrase.</p> }, { id: "b", label: "Historique", body: <p>Qui a changé quoi.</p> }]} /></Show>
          <Show name="Recherche et fenêtre" use="La fenêtre sert quand rien d’autre ne peut continuer avant ta réponse."><Button onClick={() => setPalette(true)}>Rechercher <Kbd>Ctrl K</Kbd></Button><Button onClick={() => setDialog(true)}>Ouvrir une fenêtre</Button></Show>
        </Part>

        <Part id="monde" title="Monde 3D" text="Un seul monde continu. Entrer dans un lieu rapproche la caméra et change ce qui est nommé, jamais l’image.">
          <div className="models">{SHAPES.map((k) => <figure key={k}><Model kind={k} theme={theme} size={104} /><figcaption>{KINDS[k].name}</figcaption></figure>)}</div>
          <p className="muted">Chaque famille a sa silhouette. On la reconnaît sans couleur et sans texte.</p>
          <div className="stage3d"><World places={wp} things={wt} links={wl} level={level} onLevel={(l) => { setLevel(l); setThing(undefined); }} selected={thing} onSelect={setThing} flat={flat === "2d"} theme={theme} eye={eye} inset={{ bottom: 20 }} placeLabel={() => ({ icon: Network, text: "4" })} note={(id) => ({ 3: "pas encore créé", 4: "sera supprimé" })[id]} />
            <div className="toolbar corner"><Segmented label="Vue du monde" value={flat} onChange={setFlat} options={[{ value: "3d", label: "3D" }, { value: "2d", label: "2D" }]} /><IconButton icon={RotateCw} label="Tourner" onClick={() => eye.current?.turn(Math.PI / 4)} /><IconButton icon={Maximize} label="Recadrer" onClick={() => eye.current?.reset()} /></div></div>
          <Facts rows={[["Normal", "Gris clair, nom dessous"], ["Demande ton attention", "Teinte orange, anneau et signe"], ["Calculé, pas encore créé", "Bleu clair, anneau plein"], ["Touché par le changement, estimé", "Hachuré, anneau en tirets, signe ≈"], ["Effet inconnu", "Zone hachurée autour de l’élément"], ["Va être coupé", "Tirets rouges, mot « coupé »"], ["Va disparaître", "Rouge à grosses bandes"], ["Choisi", "Anneau noir, liaisons renforcées"], ["Ailleurs", "Estompé, sans nom"]]} />
          <Facts rows={[["Entrer dans un lieu", "Clic, ou zoom avant"], ["Remonter", <span key="k">Zoom arrière, ou <Kbd>Échap</Kbd></span>], ["Se déplacer", "Glisser à gauche"], ["Tourner", <span key="t">Glisser à droite, ou <Kbd>A</Kbd> <Kbd>E</Kbd></span>]]} />
        </Part>

        <Part id="ecrans" title="Composer un écran" text="Tous les écrans suivent le même plan.">
          <Facts rows={[["À gauche", "Menu et arbre des lieux, toujours là"], ["En haut", "Où l’on est, un résumé, l’action principale"], ["Au centre", "Le monde, sur toute la place"], ["En bas", "Les commandes de la vue"], ["À droite", "Rien, sauf si tu touches un élément ou fais quelque chose"]]} />
          <div className="duo"><div className="stack"><h3 className="h-section">Un panneau</h3><p className="muted">Un titre, une phrase, les faits, une seule action en bas. Le technique est replié.</p><h3 className="h-section">Créer</h3><p className="muted">Choisir, nommer, voir dans le monde, approuver. Rien n’est créé avant l’accord.</p><h3 className="h-section">Approuver</h3><p className="muted">Avant et après dans le monde, étapes numérotées, quatre chiffres. Le bouton nomme l’environnement.</p></div>
            <div className="frame"><Panel title="Web 1" sub="Serveur · Production" start={<Model kind="server" theme={theme} size={48} />} onClose={nothing} footer={<Button variant="primary" full icon={Pencil}>Demander un changement</Button>}><p>Répond aux visiteurs de la boutique.</p><Facts rows={[["État", "Fonctionne"], ["Accès", "Fermé à Internet"], ["Coût", "≈ 16 € par mois"]]} /></Panel></div></div>
        </Part>

        <Part id="mots" title="Les mots" text="On écrit comme on parle à une personne occupée.">
          <table className="table"><thead><tr><th>Écrire</th><th>Plutôt que</th></tr></thead><tbody>{[["Voir ce qui va changer", "Générer le plan"], ["Rien n’est créé avant ton accord", "Mode lecture seule"], ["Pas lu depuis hier à 18 h", "État obsolète"], ["Ouvert à Internet", "Ingress 0.0.0.0/0"], ["Prix inconnu", "0 €"], ["Ce nom est déjà pris.", "Erreur de validation"], ["Codex attend ta décision", "1 action requise"]].map(([a, b]) => <tr key={a}><td>{a}</td><td className="muted">{b}</td></tr>)}</tbody></table>
          <ul className="rules"><li>Un bouton commence par un verbe et dit ce qui arrive.</li><li>Un chiffre estimé porte « ≈ » ou le mot « estimé ». Un chiffre inconnu est dit inconnu.</li><li>Le nom technique reste disponible dans « Détails techniques ».</li><li>Aucun fournisseur et aucun agent n’est mis en avant.</li></ul>
        </Part>

        <Part id="acces" title="Accessibilité" text="Contraste calculé ici, en direct, dans le thème affiché. Le minimum est 4,5.">
          <table className="table"><thead><tr><th>Texte</th><th>Fond</th><th>Contraste</th></tr></thead><tbody>{ratios.map(([a, b, r]) => <tr key={a + b}><td><span className="chip" style={{ color: `var(${a})`, background: `var(${b})` }}>{a}</span></td><td className="code">{b}</td><td>{r.toFixed(1).replace(".", ",")} {r >= 4.5 ? <Badge tone="ok" icon={Check}>Bon</Badge> : <Badge tone="danger" icon={TriangleAlert}>Trop faible</Badge>}</td></tr>)}</tbody></table>
          <ul className="rules"><li>Tout se fait au clavier. La vue Liste donne les mêmes éléments que le monde.</li><li>Les noms du monde sont de vrais boutons, lus par un lecteur d’écran.</li><li>Si le système demande moins de mouvement, la caméra ne vole plus.</li><li>Une commande mesure au moins 28 pixels.</li></ul>
        </Part>

        <Part id="code" title="Dans le code" text="Cette page affiche les vrais composants, ceux que l’application utilisera. Un changement dans le code change la page.">
          <pre className="code box">{`import { Button, Panel, Facts } from "./ds";
import { World } from "./ds/world/World";

<Panel title="Web 1" footer={<Button variant="primary">Demander un changement</Button>}>
  <Facts rows={[["État", "Fonctionne"]]} />
</Panel>`}</pre>
          <Facts rows={[["Emplacement", <span key="1" className="code">desktop/src/ds</span>], ["Couleurs et mesures", <span key="2" className="code">tokens.css</span>], ["Comportement au clavier", "Base UI 1.10.0, licence MIT"], ["Icônes", "Lucide 1.96.0, licence ISC"], ["Police", "Inter, licence OFL"]]} />
          <Banner icon={Check}>Base UI et Lucide ont été acceptés pour l’application le 26 décembre 2026.</Banner>
        </Part>
      </main>
      <Dialog open={dialog} onClose={() => setDialog(false)} title="Supprimer Web test ?" text="Il ne garde aucune donnée."><div className="row" style={{ justifyContent: "flex-end", marginTop: 20 }}><Button onClick={() => setDialog(false)}>Garder</Button><Button variant="danger" onClick={() => setDialog(false)}>Supprimer</Button></div></Dialog>
      <CommandPalette open={palette} onClose={() => setPalette(false)} commands={PARTS.map(([id, label]) => ({ id, label, icon: Box, group: "Parties", run: () => { location.hash = id; } }))} />
    </div>
  );
}
sayIn("fr");
createRoot(document.getElementById("root")!).render(<Providers><Page /></Providers>);
