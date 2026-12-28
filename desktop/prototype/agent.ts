// A stand-in for the agent, for the prototype only: a few requests it understands, and what it would do with them.
import { KINDS, things as SHOP, type Change, type Thing } from "./data";
import type { ShapeKind } from "../src/ds/world/shapes";

export interface Plan { change: Change; /** Where one sees it best */ place: string; /** What the agent does before it proposes, and on what */ steps: { title: string; at: string }[]; why: string }
export type Answer = { text: string; about?: [id: string, text: string][] };
/** One request, and what came of it. */
export interface Turn { said: string; by: string; plan?: Plan; answer?: Answer }

const plain = (t: string) => t.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
const WORDS: [RegExp, ShapeKind][] = [[/base|donnees? pour/, "database"], [/stockage|fichiers|sauvegarde/, "storage"], [/repartiteur/, "balancer"], [/pare-feu/, "firewall"], [/serveur|machine/, "server"], [/application|site|outil/, "app"]];
const euro = (n: number) => `${n > 0 ? "+" : "−"}${Math.abs(n)} € par mois`;
const VISIBLE = ["bureau", "vps"];

export const ideas = (on: Thing | undefined, level: string, empty = false): string[] =>
  on ? (on.id === "site" ? ["Libère de la place sur le disque"] : on.id === "nas" ? ["Libère de la place sur le disque"] : on.open && on.kind === "app" ? ["Mets-le à l’abri d’Internet", "Agrandis-le"] : !on.far ? ["Agrandis-le", "Ajoute le même à côté", "Supprime-le"] : [])
    : empty ? ["Crée une boutique en ligne"]
    : level ? ["Ajoute un serveur ici", "Ajoute une base de données pour les réservations"]
    : ["Ajoute une base de données pour les réservations", "Ajoute un serveur à la boutique", "Où sont mes données ?", "Qu’est-ce qui est ouvert à Internet ?"];

export function understand(said: string, by: string, level: string, on: Thing | undefined, things: Thing[], last?: Plan): Answer | Plan {
  const t = plain(said), id = `c${Date.now()}`;
  const base = { id, by, when: "À l’instant", state: "ready" as const, at: 0, env: on?.env === "Test" || level === "fra" ? "test" : "production", access: "Aucun nouveau", data: "Aucune touchée", undo: "Oui, sans perte", adds: [], links: [], removes: [] };
  if (/ou sont|mes donnees|quelles donnees/.test(t)) return { text: "Tes données sont à trois endroits, en dehors du test. Aucun n’est ouvert à Internet.", about: [["db", "Commandes et clients, AWS"], ["nas", "Documents de l’équipe, Bureau de Paris"], ["st", "Exports de l’outil, Azure"]] };
  if (/qu.est-ce qui est ouvert|expose/.test(t)) return { text: "Trois éléments sont ouverts à Internet. Aucun ne garde de données.", about: [["lb", "Reçoit les visiteurs de la boutique"], ["site", "Présente l’entreprise"], ["app", "Outil interne, à vérifier"]] };

  const smaller = /plus petit|moins cher/.test(t), bigger = /plus grand|agrandi|puissan/.test(t), draft = last?.change.adds[0];
  if ((smaller || bigger) && !on && last && draft) {
    const sizes = KINDS[draft.kind].cost!, cost = sizes[Math.max(0, Math.min(2, sizes.indexOf(draft.cost!) + (bigger ? 1 : -1)))]!;
    return { ...last, why: `J’ai changé la taille. Le reste ne bouge pas.`, steps: [{ title: "Change la taille", at: draft.id }], change: { ...last.change, id, by, adds: [{ ...draft, cost }], cost: euro(cost) } };
  }
  if (on?.far) return { text: `Je vois ${on.name}, mais rien ne me donne accès à lui. Relie-le, et je pourrai le gérer.` };
  if (on && VISIBLE.includes(on.place) && (bigger || /supprim|enleve|retire|meme|copie|double/.test(t))) return { text: `Je gère l’intérieur de ce serveur. Sa taille et son existence se décident chez ${on.place === "vps" ? "l’hébergeur" : "toi"}.` };
  if (on && /abri|ferme|protege|prive/.test(t)) {
    if (!on.open) return { text: `${on.name} est déjà fermé à Internet.` };
    if (on.kind === "balancer") return { text: `${on.name} reçoit tes visiteurs. Le fermer couperait la boutique. Les serveurs derrière lui, eux, sont déjà à l’abri.` };
    const user = on.id === "app" ? things.find((x) => x.id === "site") : undefined;
    return { place: on.place, why: user ? `${user.name} s’en sert. Je garde donc cet accès, et je ferme le reste.` : "Plus personne ne pourra l’ouvrir depuis Internet.", steps: [{ title: "Cherche qui s’en sert", at: on.id }, { title: "Mesure les conséquences", at: on.id }], change: { ...base, id: `shut${id}`, title: `Mettre ${on.name} à l’abri d’Internet`, why: "Les visiteurs venus d’Internet ne pourront plus l’ouvrir.", cost: "Inchangé", access: "1 ouverture fermée", sets: { id: on.id, open: false }, cuts: [{ from: "net", to: on.id }],
      keep: user && { label: `Laisser passer ${user.name}`, on: true, cut: { from: user.id, to: on.id }, hit: { id: user.id, text: "Ne pourra plus lire les stocks" } },
      ops: [{ title: "Fermer l’accès depuis Internet", text: user ? `Sauf pour ${user.name}` : "Pour tout le monde", off: "Pour tout le monde", at: on.id }, { title: "Vérifier que tout répond", text: "Sinon, l’accès est rouvert", at: on.id }] } };
  }
  if (on && /disque|de la place|nettoie/.test(t)) return { place: on.place, why: "Il faut lancer un script sur le serveur. Ansible ne peut pas en calculer l’effet, alors je sauvegarde d’abord.", steps: [{ title: "Cherche ce qui prend de la place", at: on.id }, { title: "Écrit le script", at: on.id }],
    change: { ...base, title: `Libérer de la place sur ${on.name}`, why: "Le script supprime les vieux journaux et les paquets inutiles. Il peut toucher tout le serveur.", cost: "Inchangé", data: "Sauvegardées avant", undo: "Depuis la sauvegarde", script: "- command: journalctl --vacuum-time=7d\n- command: apt-get clean\n- command: apt-get -y autoremove", sets: { id: on.id, state: "Fonctionne, 41 % du disque", tone: undefined }, ops: [{ title: "Sauvegarder le serveur", text: "Avant toute chose", at: on.id }, { title: "Lancer le script", text: "Exactement celui que tu approuves", at: on.id }, { title: "Vérifier que tout répond", text: "Sinon, la sauvegarde est remise", at: on.id }] } };
  if (!on && /boutique en ligne|cree une boutique/.test(t) && !things.some((x) => x.id === "lb")) {
    const made: Thing[] = ["lb", "w1", "db"].map((k) => ({ ...SHOP.find((x) => x.id === k)!, state: "Fonctionne", made: undefined }));
    return { place: "par", why: "Une entrée pour les visiteurs, un serveur et une base. Seule l’entrée est ouverte à Internet.", steps: [{ title: "Dessine l’entrée", at: "lb" }, { title: "Place le serveur", at: "w1" }, { title: "Met la base à l’abri", at: "db" }],
      change: { ...base, title: "Créer la boutique en ligne", why: "Trois éléments, à Paris. Seule l’entrée est ouverte à Internet.", adds: made, links: [{ from: "net", to: "lb" }, { from: "lb", to: "w1" }, { from: "w1", to: "db" }], cost: "+102 € par mois", access: "1 ouverture", data: "Sauvegardées", ops: [{ title: "Créer la base", text: "Fermée à Internet", at: "db" }, { title: "Créer le serveur", text: "Il lit la base", at: "w1" }, { title: "Ouvrir l’entrée", text: "Le répartiteur reçoit les visiteurs", at: "lb" }, { title: "Vérifier que la boutique répond", text: "Sinon, tout est retiré", at: "lb" }] } };
  }
  if (on && bigger) {
    const sizes = KINDS[on.kind].cost ?? [], cost = sizes.find((c) => c > (on.cost ?? 0));
    if (!cost) return { text: `${on.name} a déjà la plus grande taille proposée.` };
    return { place: on.place, why: `${on.name} aura environ deux fois plus de puissance.`, steps: [{ title: `Lit ${on.name}`, at: on.id }, { title: "Compare les tailles et les prix", at: on.id }], change: { ...base, title: `Agrandir ${on.name}`, why: "Il redémarre. L’arrêt dure environ une minute.", cost: euro(cost - on.cost!), sets: { id: on.id, cost, state: "Fonctionne" }, ops: [{ title: "Passer à la taille au-dessus", text: "Arrêt d’environ une minute", at: on.id }, { title: "Vérifier qu’il répond", text: "Sinon, la taille d’avant est remise", at: on.id }] } };
  }
  if (on && /supprim|enleve|retire/.test(t)) {
    const near = things.find((x) => x.place === on.place && x.id !== on.id && x.kind !== "internet") ?? on;
    return { place: on.place, why: on.data ? "Attention, il garde des données. Je propose de les sauvegarder d’abord." : "Il ne garde aucune donnée.", steps: [{ title: "Cherche ce qui en dépend", at: near.id }, { title: `Prépare le retrait de ${on.name}`, at: on.id }], change: { ...base, title: `Supprimer ${on.name}`, why: "Tu l’as demandé.", removes: [on.id], cost: euro(-(on.cost ?? 0)), data: on.data ? "Sauvegardées, puis supprimées ici" : "Aucune touchée", undo: on.data ? "Depuis la sauvegarde" : "Oui, sans perte", ops: [...(on.data ? [{ title: "Sauvegarder ses données", text: "Gardées 30 jours", at: on.id }] : []), { title: `Supprimer ${on.name}`, text: "Plus rien ne lui est envoyé avant", at: on.id }] } };
  }
  const kind = on && /meme|copie|double/.test(t) ? on.kind : WORDS.find(([w]) => w.test(t))?.[1];
  if (!kind) return { text: "Dans ce prototype, je comprends seulement quelques demandes : ajouter un serveur, une base ou un stockage, agrandir ou supprimer l’élément choisi, trouver tes données." };
  const place = on?.place ?? (level === "cb" || level === "fra" || level === "pub" || VISIBLE.includes(level) ? level : kind === "balancer" ? "pub" : "pri");
  if (VISIBLE.includes(place)) return { text: "Rien ne peut être créé ici à distance. Je peux le faire dans AWS ou Azure." };
  const data = kind === "database" || kind === "storage";
  if (data && /internet|public/.test(t)) return { text: "Ta règle interdit d’ouvrir des données à Internet. Je peux préparer la même chose, fermée." };
  const wanted = /pour (?:les |la |le |l.|des |mes )?([\p{L}-]{3,})/iu.exec(said)?.[1], taken = (n: string) => things.some((x) => x.name === n);
  let name = wanted ? wanted[0]!.toUpperCase() + wanted.slice(1) : on ? on.name.replace(/ \d+$/, "") : kind === "server" && place === "pri" ? "Web" : KINDS[kind].name;
  if (!wanted || taken(name)) { let n = on || kind === "server" ? 2 : 1; while (taken(n === 1 ? name : `${name} ${n}`)) n++; if (n > 1) name = `${name} ${n}`; }
  const cost = KINDS[kind].cost![kind === "server" || data ? 0 : 1]! + (on?.cost && kind === on.kind ? on.cost - KINDS[kind].cost![0]! : 0), thing: Thing = { id: `t${id}`, name, kind, place, role: `${KINDS[kind].text}.`, state: "Fonctionne", cost, data, code: "nouveau, à écrire", env: place === "fra" ? "Test" : "Production" };
  const beside = things.find((x) => x.place === place && x.kind === "server"), base1 = things.find((x) => x.place === place && x.kind === "database"), lb = place === "pri" && things.some((x) => x.id === "lb") ? "lb" : undefined;
  const links = data ? things.filter((x) => x.place === place && x.kind === "server").map((x) => ({ from: x.id, to: thing.id })) : kind === "server" ? [...(lb ? [{ from: lb, to: thing.id }] : []), ...(base1 ? [{ from: thing.id, to: base1.id }] : [])] : [];
  const read = on ?? beside ?? things.find((x) => x.place === place);
  return {
    place, why: !on && place !== level && beside ? `Je l’ai placé à côté de ${beside.name}, qui en aura besoin. J’ai pris la plus petite taille, on peut l’agrandir plus tard.` : "J’ai pris la plus petite taille qui convient, et il reste fermé à Internet.",
    steps: [...(read ? [{ title: "Lit ce qui est autour", at: read.id }] : []), { title: `Écrit le code de ${name}`, at: thing.id }, { title: "Calcule le coût et les accès", at: thing.id }],
    change: { ...base, env: place === "fra" ? "test" : "production", title: `Créer ${name}`, why: "La plus petite taille qui convient, fermée à Internet.", adds: [thing], links, cost: euro(cost), ops: [{ title: `Créer ${name}`, text: "Fermé à Internet", at: thing.id }, ...(links.length ? [{ title: "Le relier", text: `À ${links.length} élément${links.length > 1 ? "s" : ""}`, at: thing.id }] : []), { title: "Vérifier qu’il répond", text: "Sinon, il est retiré", at: thing.id }] },
  };
}
