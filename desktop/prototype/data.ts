// A made-up company, for the prototype only. Prices, states and names are samples.
import { AppWindow, Building2, Cloud, Database, DoorOpen, Globe, HardDrive, MapPin, Network, Server, Shield, Split, type LucideIcon } from "lucide-react";
import type { ShapeKind } from "../src/ds/world/shapes";
import type { WLink, WPlace, WThing } from "../src/ds/world/layout";

export interface Place extends WPlace { icon: LucideIcon; what: string }
export interface Thing extends WThing { role: string; state: string; cost?: number; open?: boolean; env?: string; /** Where it stands in the code that manages it */ code?: string; /** The format of the code that manages it. None until its code is written */ made?: string; /** Seen from something else: nothing gives access to it, so it cannot be managed */ far?: boolean; data?: boolean; by?: string }

export const KINDS: Record<ShapeKind, { name: string; icon: LucideIcon; text: string; cost?: number[] }> = {
  server: { name: "Serveur", icon: Server, text: "Fait tourner un programme", cost: [9, 16, 31] },
  database: { name: "Base de données", icon: Database, text: "Garde et retrouve des informations", cost: [28, 66, 130] },
  storage: { name: "Stockage", icon: HardDrive, text: "Garde des fichiers", cost: [2, 8, 24] },
  app: { name: "Application web", icon: AppWindow, text: "Un site ou un outil, à partir de son code", cost: [7, 28, 55] },
  balancer: { name: "Répartiteur", icon: Split, text: "Partage les visiteurs entre plusieurs serveurs", cost: [20, 20, 20] },
  firewall: { name: "Pare-feu", icon: Shield, text: "Filtre ce qui entre et ce qui sort", cost: [6, 6, 6] },
  gateway: { name: "Passerelle", icon: DoorOpen, text: "Relie deux réseaux", cost: [30, 30, 30] },
  internet: { name: "Internet", icon: Globe, text: "Tout ce qui est dehors" },
  other: { name: "Autre", icon: Server, text: "Un équipement ou un service" },
};

export const places: Place[] = [
  { id: "bureau", name: "Bureau de Paris", parent: "", icon: Building2, what: "Sur site" },
  { id: "ca", name: "AWS", parent: "", icon: Cloud, what: "Cloud" },
  { id: "vps", name: "Hébergeur VPS", parent: "", icon: Server, what: "Hébergeur" },
  { id: "cb", name: "Azure", parent: "", icon: Cloud, what: "Cloud" },
  { id: "par", name: "Région Paris", parent: "ca", icon: MapPin, what: "Région" },
  { id: "fra", name: "Région Francfort", parent: "ca", icon: MapPin, what: "Région" },
  { id: "pub", name: "Réseau public", parent: "par", icon: Network, what: "Réseau" },
  { id: "pri", name: "Réseau privé", parent: "par", icon: Network, what: "Réseau" },
];
export const things: Thing[] = [
  { id: "net", name: "Internet", kind: "internet", place: "", role: "Tes visiteurs, et tout ce qui est dehors.", state: "" },
  { id: "fw", name: "Pare-feu", kind: "firewall", place: "bureau", role: "Filtre ce qui entre et ce qui sort du bureau.", state: "Aperçu depuis Fichiers, pas relié", far: true },
  { id: "nas", name: "Fichiers", kind: "storage", place: "bureau", role: "Garde les documents de l’équipe.", state: "Fonctionne, 61 % du disque", made: "Ansible", code: "serveurs/fichiers.yml", data: true },
  { id: "site", name: "Site vitrine", kind: "app", place: "vps", role: "Présente l’entreprise aux visiteurs.", state: "Fonctionne", cost: 12, open: true, env: "Production", made: "Ansible", code: "serveurs/vitrine.yml" },
  { id: "lb", name: "Répartiteur", kind: "balancer", place: "pub", role: "Partage les visiteurs entre les serveurs de la boutique.", state: "Fonctionne", cost: 20, open: true, env: "Production", made: "OpenTofu", code: "boutique/main.tf, ligne 31" },
  { id: "w1", name: "Web 1", kind: "server", place: "pri", role: "Répond aux visiteurs de la boutique.", state: "Fonctionne, chargé à 88 %", cost: 16, env: "Production", made: "OpenTofu", code: "boutique/main.tf, ligne 58" },
  { id: "w2", name: "Web 2", kind: "server", place: "pri", role: "Répond aux visiteurs de la boutique.", state: "Fonctionne, chargé à 88 %", cost: 16, env: "Production", made: "OpenTofu", code: "boutique/main.tf, ligne 58" },
  { id: "db", name: "Base boutique", kind: "database", place: "pri", role: "Garde les commandes et les clients.", state: "Fonctionne, sauvegardée à 2 h", cost: 66, env: "Production", made: "OpenTofu", code: "boutique/main.tf, ligne 94", data: true },
  { id: "tw", name: "Web test", kind: "server", place: "fra", role: "Sert à essayer la boutique avant la production.", state: "Fonctionne", cost: 16, env: "Test", made: "OpenTofu", code: "test/main.tf, ligne 12" },
  { id: "td", name: "Base test", kind: "database", place: "fra", role: "Garde de fausses commandes pour les essais.", state: "Fonctionne", cost: 26, env: "Test", made: "OpenTofu", code: "test/main.tf, ligne 40", data: true },
  { id: "app", name: "Outil interne", kind: "app", place: "cb", role: "Suit les stocks. Site vitrine y lit ce qui est disponible.", state: "Fonctionne", cost: 28, open: true, env: "Production", made: "Bicep", code: "interne/main.bicep, ligne 8" },
  { id: "st", name: "Exports", kind: "storage", place: "cb", role: "Garde les exports de l’outil interne.", state: "Fonctionne", cost: 8, env: "Production", made: "Bicep", code: "interne/main.bicep, ligne 27", data: true },
];
/** The same company as it is found the first time: only the shop already had its code. */
export const found: Thing[] = things.map((t) => (["pub", "pri", ""].includes(t.place) || t.far ? t : { ...t, made: undefined, code: undefined }));
export const links: WLink[] = [
  { from: "net", to: "fw" }, { from: "fw", to: "nas" }, { from: "net", to: "site" }, { from: "net", to: "lb" }, { from: "lb", to: "w1" }, { from: "lb", to: "w2" },
  { from: "w1", to: "db" }, { from: "w2", to: "db" }, { from: "tw", to: "td" }, { from: "net", to: "app" }, { from: "app", to: "st" }, { from: "site", to: "app" },
];

/** The AI is chosen once, for the whole app, and each is offered the same way, in alphabetical order. In the app, the models are the list the maker gives for the key; these are samples of it. */
export const ADDRESS = "http://127.0.0.1:4747/mcp";
export interface Ai { id: string; name: string; maker: string; models: string[]; program?: string; line?: string }
export const AIS: Ai[] = [
  { id: "claude", name: "Claude", maker: "Anthropic", models: ["Claude Opus 5.6", "Claude Sonnet 5.6", "Claude Haiku 5.5"], program: "Claude Code", line: `claude mcp add --transport http --scope user infrarium ${ADDRESS}` },
  { id: "codex", name: "Codex", maker: "OpenAI", models: ["GPT-6.3 Astra", "GPT-6.2 Sol", "GPT-6 Luna"], program: "Codex", line: `codex mcp add infrarium --url ${ADDRESS}` },
  { id: "deepseek", name: "DeepSeek", maker: "DeepSeek", models: ["DeepSeek V4 Pro", "DeepSeek V4.1 Flash"] },
  { id: "gemini", name: "Gemini", maker: "Google", models: ["Gemini 4 Argon", "Gemini 3.8 Flash", "Gemini 3.5 Flash-Lite"], program: "Gemini CLI", line: `gemini mcp add --transport http --scope user infrarium ${ADDRESS}` },
  { id: "other", name: "Autre", maker: "ce service", models: ["grand-modele", "petit-modele"] },
];

/** That one AI is Infrarium's own agent. The person's program is an extra, connected by MCP. */
export type Way = "program" | "inside";
export interface Agent { id: Way; name: string }
export const agentsOf = (ai: Ai): Agent[] => [{ id: "inside", name: "Agent d’Infrarium" }, { id: "program", name: ai.program ?? "Ton programme" }];

/** One step of a change: what is done, to what, where. */
export interface Op { title: string; text: string; at: string; /** What it says once the choice below is off */ off?: string }
export interface Change {
  id: string; title: string; by: string; when: string; why: string; env: string; state: "ready" | "running" | "failed" | "done" | "refused" | "undone"; at: number;
  ops: Op[]; adds: Thing[]; links: WLink[]; removes: string[]; cost: string; access: string; data: string; undo: string;
  /** What is different on a thing once this is done */
  sets?: Partial<Thing> & { id: string };
  /** The format of the code it is written in */
  how?: string;
  /** Links that stop, and who feels it */
  cuts?: WLink[]; hits?: { id: string; text: string }[];
  /** A script: nobody knows its effect beforehand. The person reads all of it. */
  script?: string;
  /** Something the person may want otherwise, with what it then cuts */
  keep?: { label: string; on: boolean; cut: WLink; hit: { id: string; text: string } };
  /** Where it stops the first time, why, and what the agent proposes */
  stop?: { at: number; /** What could not be joined */ link: WLink; why: string; fix: string };
}
export const changes: Change[] = [
  {
    id: "samedi", title: "Préparer la boutique pour samedi", by: "Agent d’Infrarium", when: "Il y a 6 min", why: "Deux fois plus de visiteurs sont attendus. Les deux serveurs sont déjà chargés à 88 % aux heures de pointe.", env: "production", state: "ready", at: 0,
    ops: [{ title: "Créer le serveur Web 3", text: "Réseau privé, fermé à Internet", at: "w3" }, { title: "Lui envoyer des visiteurs", text: "Par le répartiteur", at: "w3" }, { title: "Vérifier que la boutique répond", text: "Sinon, tout est remis comme avant", at: "w3" }],
    how: "OpenTofu",
    stop: { at: 1, link: { from: "lb", to: "w3" }, why: "Web 3 est créé, mais le répartiteur n’arrive pas à le joindre. Personne n’y est envoyé, et la boutique fonctionne comme avant.", fix: "Autoriser le répartiteur, et reprendre" },
    adds: [{ id: "w3", name: "Web 3", kind: "server", place: "pri", role: "Répond aux visiteurs de la boutique.", state: "Fonctionne", cost: 16, env: "Production", made: "OpenTofu", code: "boutique/main.tf, ligne 58" }],
    links: [{ from: "lb", to: "w3" }, { from: "w3", to: "db" }], removes: [], cost: "+16 € par mois", access: "Aucun nouveau", data: "Aucune touchée", undo: "Oui, sans perte",
  },
  {
    id: "exports", title: "Fermer l’accès public aux exports", by: "Agent d’Infrarium", when: "Hier à 16 h 40", why: "Le stockage était lisible par tout Internet.", env: "production", how: "Bicep", state: "done", at: 2,
    ops: [{ title: "Retirer l’accès public", text: "Exports, Azure", at: "st" }, { title: "Vérifier que l’outil marche encore", text: "Outil interne", at: "app" }], adds: [], links: [], removes: [], cost: "Inchangé", access: "1 accès fermé", data: "Aucune touchée", undo: "Oui",
  },
  {
    id: "nuit", title: "Remplacer Web 2, en panne", by: "Agent d’Infrarium", when: "Cette nuit à 3 h 12", why: "Web 2 ne répondait plus. Ta règle permet de remplacer seul un serveur qui ne garde pas de données.", env: "production", how: "OpenTofu", state: "done", at: 3,
    ops: [{ title: "Créer un serveur identique", text: "Réseau privé", at: "w2" }, { title: "Lui envoyer les visiteurs", text: "Par le répartiteur", at: "lb" }, { title: "Supprimer l’ancien", text: "Aucune donnée dessus", at: "w2" }], adds: [], links: [], removes: [], cost: "Inchangé", access: "Aucun nouveau", data: "Aucune touchée", undo: "Oui",
  },
];
