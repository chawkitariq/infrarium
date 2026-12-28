// A stand-in for the agent when something is dropped into the world, for the prototype only: what it would connect, and why.
import { KINDS, type Thing } from "./data";
import type { ShapeKind } from "../src/ds/world/shapes";

/** Something the person already has, found by reading their sources. */
export interface Found { id: string; name: string; kind: ShapeKind; from: string }
export const FOUND: Found[] = [
  { id: "atelier", name: "atelier", kind: "server", from: "Dans ta configuration SSH" },
  { id: "compta", name: "compta", kind: "database", from: "Vue en lisant « atelier »" },
];

/** What was dropped, and what the person has decided since. */
export interface Fit { id: string; kind: ShapeKind; have?: Found; place: string; name: string; use?: string; size: number; /** To the Internet, when the person said so */ open?: boolean; off: string[]; extra: { from: string; to: string }[]; /** How much the agent has done: -2 there is none, -1 reads, then one link at a time */ at: number }
export interface Wire { from: string; to: string; title: string; why: string; /** It is already so */ seen?: boolean }
export interface Design { name: string; place: string; ask?: { text: string; options: { value: string; label: string; hint?: string }[]; value: string }; wires: Wire[]; cost?: number; open: boolean; data: boolean; env: string }

/** Places where something can be made, as code or directly. A rented server or an office has no tool for that. */
const OPEN = ["pub", "pri", "fra", "cb"];
export const canDrop = (place: string, have?: Found): string | undefined =>
  !place ? "Dépose-le dans un lieu" : !have && !OPEN.includes(place) && !["ca", "par"].includes(place) ? "Rien ne peut être créé ici à distance" : undefined;

export function integrate(f: Fit, things: Thing[]): Design {
  const x = f.id, wide = ["ca", "par"].includes(f.place) && !f.have, place = wide ? (f.kind === "balancer" ? "pub" : "pri") : f.place, shop = place === "pri" || place === "pub";
  const near = things.filter((t) => (shop ? ["pri", "pub"].includes(t.place) : t.place === place) && t.id !== "net"), of = (...k: ShapeKind[]) => near.filter((t) => k.includes(t.kind));
  const servers = of("server"), users = of("server", "app"), db = of("database")[0], store = of("storage")[0], lb = of("balancer")[0], wall = of("firewall")[0];
  const data = f.kind === "database" || f.kind === "storage", list = (l: Thing[]) => l.map((t) => t.name).join(" et "), whose = shop ? "La boutique" : place === "fra" ? "La boutique de test" : users[0] ? users[0].name : "";
  const wires: Wire[] = [], add = (from: string, to: string, title: string, why: string, seen?: boolean) => void wires.push({ from, to, title, why, seen });
  let ask: Design["ask"];
  const open = f.kind === "balancer" || !!f.open;
  const question = (text: string, options: { value: string; label: string; hint?: string }[]) => { ask = { text, options, value: f.use ?? options[0]!.value }; return ask.value; };

  if (open && f.kind === "server") add("net", x, "Ouvert à tous les visiteurs", "Tu l’as choisi.");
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
    if (open) add("net", x, "Ouverte à tous les visiteurs", "Tu l’as choisi.");
    else add("fw", x, "Ouverte depuis le Bureau de Paris", "C’est le seul endroit d’où ton équipe se connecte.");
    if (db ?? store) add(x, (db ?? store)!.id, `Garde ses données dans ${(db ?? store)!.name}`, "Déjà là, sans coût de plus.");
  } else if (f.kind === "balancer") {
    add("net", x, "Reçoit les visiteurs", "C’est son rôle. Les serveurs restent fermés.");
    servers.slice(0, 2).forEach((t) => add(x, t.id, `Partage vers ${t.name}`, "Il répond déjà aux visiteurs."));
  } else users.slice(0, 2).forEach((t) => add(x, t.id, `Filtre ce qui arrive à ${t.name}`, "Seul ce que tu utilises déjà reste ouvert."));

  const taken = new Set(things.filter((t) => t.id !== x).map((t) => t.name)), first = f.kind === "server" && place === "pri" && !f.have ? "Web" : KINDS[f.kind].name;
  let name = f.name || f.have?.name || first;
  if (!f.name && !f.have) for (let n = 2; [...taken].some((t) => t === name || (n === 2 && t.startsWith(`${first} `))) || taken.has(name); n++) name = `${first} ${n}`;
  const cost = f.have ? undefined : KINDS[f.kind].cost?.[f.size];
  const real = wires.filter((w) => [w.from, w.to].every((id) => id === x || things.some((t) => t.id === id)));
  return {
    name, place, ask, wires: real, cost, open, data, env: place === "fra" ? "Test" : "Production",
  };
}
