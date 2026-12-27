// A stand-in for the agent when something is dropped into the world, for the prototype only: what it would connect, and why.
import { KINDS, type Thing } from "./data";
import type { ShapeKind } from "../src/ds/world/shapes";

/** Something the person already has, found by reading their sources. */
export interface Found { id: string; name: string; kind: ShapeKind; from: string; read: string }
export const FOUND: Found[] = [
  { id: "atelier", name: "atelier", kind: "server", from: "Dans ta configuration SSH", read: "Linux, 3 programmes, 41 % du disque" },
  { id: "compta", name: "compta", kind: "database", from: "Vue en lisant « atelier »", read: "12 tables, dernière écriture hier" },
  { id: "photos", name: "photos", kind: "storage", from: "Dans le code de l’outil interne", read: "214 Go, 38 000 fichiers" },
];

/** What was dropped, and what the person has decided since. */
export interface Fit { id: string; kind: ShapeKind; have?: Found; place: string; name: string; use?: string; size: number; off: string[]; extra: { from: string; to: string }[]; /** How much the agent has done: -2 there is none, -1 reads, then one link at a time */ at: number }
export interface Wire { from: string; to: string; title: string; why: string; /** It is already so */ seen?: boolean }
export interface Design { name: string; place: string; moved?: string; reads: string; ask?: { text: string; options: { value: string; label: string; hint?: string }[]; value: string }; wires: Wire[]; choices: [string, string, string][]; cost?: number; open: boolean; data: boolean; env: string }

/** Places whose code Infrarium has. Elsewhere it can show, not create. */
const CODED = ["pub", "pri", "fra", "cb"];
export const canDrop = (place: string, have?: Found): string | undefined =>
  !place ? "Dépose-le dans un lieu" : !have && !CODED.includes(place) && !["ca", "par"].includes(place) ? "Visible seulement, rien ne peut y être créé" : undefined;

export function integrate(f: Fit, things: Thing[]): Design {
  const x = f.id, wide = ["ca", "par"].includes(f.place) && !f.have, place = wide ? (f.kind === "balancer" ? "pub" : "pri") : f.place, shop = place === "pri" || place === "pub";
  const near = things.filter((t) => (shop ? ["pri", "pub"].includes(t.place) : t.place === place) && t.id !== "net"), of = (...k: ShapeKind[]) => near.filter((t) => k.includes(t.kind));
  const servers = of("server"), users = of("server", "app"), db = of("database")[0], store = of("storage")[0], lb = of("balancer")[0], wall = of("firewall")[0], like = near.find((t) => t.kind === f.kind);
  const data = f.kind === "database" || f.kind === "storage", list = (l: Thing[]) => l.map((t) => t.name).join(" et "), whose = shop ? "La boutique" : place === "fra" ? "La boutique de test" : users[0] ? users[0].name : "";
  const wires: Wire[] = [], add = (from: string, to: string, title: string, why: string, seen?: boolean) => void wires.push({ from, to, title, why, seen });
  let ask: Design["ask"], open = false;
  const question = (text: string, options: { value: string; label: string; hint?: string }[]) => { ask = { text, options, value: f.use ?? options[0]!.value }; return ask.value; };

  if (data) {
    const use = users.length ? question("Qui va s’en servir ?", [{ value: "near", label: whose, hint: `Par ${list(users)}` }, { value: "none", label: "Personne pour l’instant" }]) : "none";
    if (use === "near") users.forEach((t) => add(t.id, x, `${t.name} peut la joindre`.replace("la", f.kind === "storage" ? "le" : "la"), t.id === "w1" || t.id === "w2" ? "Il fait tourner la boutique. L’accès est ouvert pour lui seul." : "Il en a besoin pour travailler. L’accès est ouvert pour lui seul.", !!f.have && t === users[0]));
  } else if (f.kind === "server") {
    const use = question("Que fera ce serveur ?", [...(lb ? [{ value: "web", label: "Répondre aux visiteurs", hint: `Avec ${list(servers.slice(0, 2))}, qui sont chargés à 88 %` }] : []), ...(db || store ? [{ value: "job", label: "Travailler en arrière-plan", hint: `Il lit ${(db ?? store)!.name}, sans visiteurs` }] : []), { value: "none", label: "Je décide plus tard", hint: "Il reste isolé" }]);
    if (wall && use !== "none") add(wall.id, x, `Passe par ${wall.name}`, f.have ? "Il est déjà derrière lui. Rien à changer." : "Comme tout ce qui est dans ce lieu.", !!f.have);
    if (use === "web") add(lb!.id, x, `${lb!.name} lui envoie des visiteurs`, `Il prend une part égale, comme ${servers[0]!.name}.`);
    if (use !== "none" && db) add(x, db.id, `Peut lire et écrire dans ${db.name}`, servers[0] ? `C’est ce que fait déjà ${servers[0].name}.` : "Il en a besoin pour travailler.");
    else if (use !== "none" && store) add(x, store.id, `Garde ses fichiers dans ${store.name}`, "C’est le stockage de ce lieu.");
  } else if (f.kind === "app") {
    const use = question("Qui va l’utiliser ?", [{ value: "team", label: "Ton équipe", hint: "Fermée à Internet, ouverte depuis le bureau" }, { value: "all", label: "Tout le monde", hint: "Ouverte à Internet" }]);
    open = use === "all";
    if (open) add("net", x, "Ouverte à tous les visiteurs", "Tu l’as choisi. C’est la seule ouverture.");
    else add("fw", x, "Ouverte depuis le Bureau de Paris", "C’est le seul endroit d’où ton équipe se connecte.");
    if (db ?? store) add(x, (db ?? store)!.id, `Garde ses données dans ${(db ?? store)!.name}`, "Déjà là, sans coût de plus.");
  } else if (f.kind === "balancer") {
    open = true;
    add("net", x, "Reçoit les visiteurs", "C’est son rôle. Les serveurs restent fermés.");
    servers.slice(0, 2).forEach((t) => add(x, t.id, `Partage vers ${t.name}`, "Il répond déjà aux visiteurs."));
  } else users.slice(0, 2).forEach((t) => add(x, t.id, `Filtre ce qui arrive à ${t.name}`, "Seul ce que tu utilises déjà reste ouvert."));

  const taken = new Set(things.filter((t) => t.id !== x).map((t) => t.name)), first = f.kind === "server" && place === "pri" && !f.have ? "Web" : KINDS[f.kind].name;
  let name = f.name || f.have?.name || first;
  if (!f.name && !f.have) for (let n = 2; [...taken].some((t) => t === name || (n === 2 && t.startsWith(`${first} `))) || taken.has(name); n++) name = `${first} ${n}`;
  const cost = f.have ? undefined : KINDS[f.kind].cost?.[f.size];
  return {
    name, place, ask, wires, cost, open, data, env: place === "fra" ? "Test" : "Production",
    moved: wide ? `Placé dans ${place === "pub" ? "Réseau public, là où arrivent les visiteurs" : "Réseau privé, à côté de ce qu’il va utiliser"}.` : undefined,
    reads: near.length ? near.slice(0, 3).map((t) => t.name).join(", ") : "ce lieu, encore vide",
    choices: [
      ...(f.have ? [["Lu dessus", f.have.read, "En lecture seule"] as [string, string, string]] : []),
      ["Internet", open ? "Ouvert" : "Fermé", open ? "C’est nécessaire à son rôle" : data ? "Ta règle : jamais de données ouvertes" : "Rien ne demande de l’ouvrir"],
      ...(data ? [["Sauvegarde", "Chaque nuit, 30 jours", like ? `Comme ${like.name}` : "Le réglage conseillé"] as [string, string, string]] : []),
      ...(f.kind === "server" && !f.have ? [["Système", servers[0] ? `Le même que ${servers[0].name}` : "Linux, version stable", "Un seul système à tenir à jour"] as [string, string, string]] : []),
    ],
  };
}
