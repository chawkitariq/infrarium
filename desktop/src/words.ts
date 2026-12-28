// The engine's own words, in French. words.test.ts keeps this list complete.
import type { Schemas } from "./client";
import { placeName } from "./regions";
import { language, T } from "./text";

export const WORDS: Record<string, string> = {
  "Private network (VPC)": "Réseau privé (VPC)", "Private network": "Réseau privé", Subnet: "Sous-réseau", Server: "Serveur", "Spot server": "Serveur temporaire", "Server group": "Groupe de serveurs",
  "Container cluster": "Groupe de conteneurs", "Container service": "Service de conteneurs", "Kubernetes cluster": "Groupe Kubernetes", "Kubernetes servers": "Serveurs Kubernetes", Function: "Fonction", "Web app": "Application web",
  Database: "Base de données", "Database cluster": "Groupe de bases de données", "Database server": "Serveur de base de données", Table: "Table", Cache: "Cache", Bucket: "Espace de stockage", "Shared files": "Fichiers partagés", Disk: "Disque",
  "Storage account": "Compte de stockage", "Image registry": "Registre d’images", "Load balancer": "Répartiteur de charge", "NAT gateway": "Passerelle NAT", "API gateway": "Passerelle d’API", "Content delivery": "Diffusion de contenu",
  "Private connection (VPN)": "Connexion privée (VPN)", "Domain name": "Nom de domaine", Queue: "File d’attente", Notifications: "Notifications", "Encryption key": "Clé de chiffrement", Secret: "Secret", "Secret store": "Coffre à secrets", "Resource group": "Groupe de ressources",
  Internet: "Internet", Storage: "Stockage", Gateway: "Passerelle", Network: "Réseau", "Access rules": "Règles d’accès", Identity: "Identité", Other: "Autre",
  "App hosting plan": "Offre d’hébergement", "Bucket setting": "Réglage de l’espace de stockage", "Cache subnets": "Sous-réseaux du cache", "Database content": "Contenu de la base", "Database settings": "Réglages de la base", "Database subnets": "Sous-réseaux de la base",
  "Disk link": "Lien de disque", "Health check": "Contrôle de santé", "Internet gateway": "Passerelle Internet", Listener: "Point d’écoute", "Listener rule": "Règle d’écoute", "Load balancer rule": "Règle de répartition", "NAT gateway link": "Lien de passerelle NAT",
  Name: "Nom", "Network card": "Carte réseau", "Network link": "Lien réseau", "Network rules": "Règles réseau", "Private name": "Nom privé", "Public address": "Adresse publique", "Public address link": "Lien d’adresse publique",
  Route: "Route", "Route table": "Table de routage", "Route table link": "Lien de table de routage", "SSH public key": "Clé SSH publique", "Secret value": "Valeur de secret", "Security group": "Groupe de sécurité", "Security group link": "Lien de groupe de sécurité",
  "Security rule": "Règle de sécurité", "Security rule (in)": "Règle de sécurité (entrée)", "Security rule (out)": "Règle de sécurité (sortie)", "Server template": "Modèle de serveur", "Storage folder": "Dossier de stockage", Target: "Cible", "Target group": "Groupe cible",
  "Network device": "Équipement réseau", Firewall: "Pare-feu", System: "Système", Processors: "Processeurs", Memory: "Mémoire", "Running for (days)": "En marche depuis (jours)",
  Size: "Taille", Engine: "Moteur", Version: "Version", "Storage (GB)": "Stockage (Go)", "Standby copy": "Copie de secours", Encrypted: "Chiffré", "Open to the internet": "Ouvert à Internet", Addresses: "Adresses", Zone: "Zone", Port: "Port", Protocol: "Protocole",
  "From port": "Depuis le port", "To port": "Jusqu’au port", Type: "Type", "Internal only": "Interne seulement", Wanted: "Voulu", Minimum: "Minimum", Maximum: "Maximum", Runtime: "Environnement d’exécution", "Memory (MB)": "Mémoire (Mo)", "Timeout (s)": "Délai (s)",
  "Runs on": "Tourne sur", Billing: "Facturation", "Deletion protection": "Protégé contre la suppression", "Backups kept (days)": "Sauvegardes gardées (jours)", "Skips final backup": "Sans dernière sauvegarde", Destination: "Destination",
  "Can be destroyed with its content": "Peut être supprimé avec son contenu", yes: "oui", no: "non", true: "oui", false: "non", Yes: "Oui", No: "Non",
  "Domain setting": "Réglage du domaine", "Tunnel setting": "Réglage du tunnel", "Function setting": "Réglage de la fonction", "Load balancer setting": "Réglage du répartiteur", "Private tunnel": "Tunnel privé", "Queue reader": "Lecteur de la file", "Disk type": "Type de disque", Nodes: "Machines", "Goes through the proxy": "Passe par le proxy",
  "Also open to": "Ouvert aussi à", "Known when it runs": "Connu à l’exécution", "Only in the code": "Seulement dans le code", "Everyone outside": "Tout l’extérieur",
  State: "État", Stopped: "Arrêté", "the program was not found on this computer": "le programme est introuvable sur cet ordinateur", "the sign-in has ended or was refused": "la connexion a pris fin ou a été refusée", "this sign-in may not read it": "cet accès n’a pas le droit de le lire", "the provider could not be reached": "le fournisseur est injoignable", "it did not answer in time": "pas de réponse à temps", "the program answered with an error": "le programme a répondu par une erreur", "this sign-in now opens another account": "cet accès ouvre maintenant un autre compte", "a part of it could not be read this time": "une partie n’a pas pu être lue cette fois", "the list is too long to be read whole": "la liste est trop longue pour être lue en entier",
};

const LISTS: Record<string, string> = { "API gateways": "Passerelles d’API", "Buckets": "Espaces de stockage", "Container clusters": "Groupes de conteneurs", "Container services": "Services de conteneurs", "Databases": "Bases de données", "Domains": "Domaines", "Image registries": "Registres d’images", "Kubernetes clusters": "Groupes Kubernetes", "Notifications": "Notifications", "Queues": "Files d’attente", "Tables": "Tables", "Targets": "Cibles", "Tunnels": "Tunnels", "Web apps": "Applications web", "Where some buckets are": "Lieu de certains espaces de stockage", "Caches": "Caches", "Content delivery": "Diffusion de contenu", "Database clusters": "Groupes de bases de données", "Disks": "Disques", "Domain names": "Noms de domaine", "Functions": "Fonctions", "Internet gateways": "Passerelles Internet", "Listeners": "Points d’écoute", "Load balancers": "Répartiteurs de charge", "NAT gateways": "Passerelles NAT", "Networks": "Réseaux", "Public addresses": "Adresses publiques", "Route tables": "Tables de routage", "Security groups": "Groupes de sécurité", "Server groups": "Groupes de serveurs", "Servers": "Serveurs", "Shared files": "Fichiers partagés", "Subnets": "Sous-réseaux", "Target groups": "Groupes cibles", "Names": "Noms" };
/** What a reading of an account could not do. */
export const note = (n: string) => {
  if (language() !== "fr") return n;
  const m = /^(.+?)(?: of (\S+))?(?: in (\d+ regions|[a-z]+-[a-z-]+-\d))? could not be read: (.+)\.$/.exec(n);
  if (m && LISTS[m[1]!]) return `${LISTS[m[1]!]}${m[2] ? ` de ${m[2]}` : ""}${m[3] ? (/^\d+ regions/.test(m[3]) ? ` dans ${m[3].replace("regions", "régions")}` : ` à ${placeName({ name: m[3], kind: "region", origin: "code" })}`) : ""} : ${word(m[4]!)}.`;
  return n.replace(/^(\d+) networks that AWS puts in every region by itself are not drawn: nothing was found in them\.$/, "Réseaux mis par AWS et non dessinés, car rien n’y a été trouvé : $1.")
    .replace("Routes from a domain to a function are not read yet, only its own domains.", "Les routes d’un domaine vers une fonction ne sont pas encore lues, seulement ses propres domaines.")
    .replace(/^Only (\S+) was read: .*$/, "Seule la région $1 a été lue : cet accès n’a pas le droit de lire la liste des régions.");
};

/** What a rule lets in, and on which port, such as "10.0.0.0/16 on port 22". */
const range = (w: string) => w.replace(/ on every port$/, " sur tous les ports").replace(/ on a port that is not known$/, " sur un port inconnu").replace(/ on port (\S+)$/, " sur le port $1").replace(/^its own network/, "son propre réseau")
  .replace(/^the health checks of load balancers/, "les contrôles de santé des répartiteurs de charge").replace(/^every service in Azure, including those of other customers/, "tous les services d’Azure, y compris ceux d’autres clients").replace(/^(\S+) to (\S+)/, "$1 à $2");
export const word = (w: string) => (language() === "fr" ? WORDS[w] ?? range(w) : w);

/** The ports a rule opens, in one short text. */
export const openPorts = (ports: Iterable<string>) => {
  const all = [...ports], known = all.filter((p) => p !== "port not known").map(word);
  return all.includes("every port") ? T.openPorts("every port") : known.length ? T.openPorts(known.join(", ")) : T.openUnknown;
};

const PROBLEMS: Record<string, string> = {
  not_found: "Introuvable.", internal: "Le moteur a rencontré un problème.", invalid: "La demande n’a pas pu être lue.", refused: "Seul un humain peut faire cela.",
  invalid_path: "Il faut le chemin complet d’un dossier.", too_complex: "Ce dossier est trop grand ou trop complexe pour être lu sans risque. Choisis le dossier du projet lui-même.", unreadable: "Ce dossier ne peut pas être lu.",
  unknown_environment: "Cet environnement est introuvable dans le dossier.", unknown_connection: "Cette connexion est introuvable sur cet ordinateur.", two_connections: "Choisis une seule connexion par fournisseur.",
  sign_in_ended: "La connexion a pris fin ou a été refusée. Reconnecte-toi dans un terminal, puis réessaie.", program_missing: "Le programme est introuvable sur cet ordinateur.", may_not_read: "Cet accès n’a pas le droit de lire ce compte.", provider_unreachable: "Le fournisseur est injoignable.", read_in_part: "Une partie du compte n’a pas pu être lue cette fois. Ce qui est montré est plus ancien.", last_key: "C’est le seul accès à ce compte. Relie-en un autre d’abord.", too_slow: "Le compte n’a pas répondu à temps.", other_account: "Cet accès ouvre maintenant un autre compte. Relie-le à nouveau.", account_failed: "Le compte n’a pas pu être lu.", not_code: "C’est un compte, pas du code. Il peut être relu.", two_spaces: "Un changement reste dans un seul espace. Fais-en un pour chacun.",
  not_trusted: "Comparer lance le code du projet. Un humain doit d’abord lui faire confiance, et à nouveau quand ce code change.", busy: "C’est déjà en cours.",
  connection_gone: "Cette connexion n’est plus sur cet ordinateur. Choisis-en une autre.", unknown_host: "Ce nom n’est pas dans ta configuration SSH.", ssh_missing: "Le programme ssh est introuvable sur cet ordinateur.", ssh_key: "Cet ordinateur ne connaît pas encore la clé de ce serveur, ou elle a changé. Connecte-toi une fois dans un terminal et vérifie-la.", ssh_sign_in: "Le serveur a refusé la connexion. Elle doit marcher dans un terminal sans demander de mot de passe.",
  invalid_address: "Donne l’adresse de base de l’IA, comme https://exemple.com/v1.", clear_address: "L’adresse doit commencer par https, sauf si l’IA tourne sur cet ordinateur.", invalid_model: "Donne le nom d’un modèle.", invalid_key: "Le nom de la variable n’est pas valide.", limit_reached: "Cet agent a utilisé tout ce qu’il pouvait ce mois-ci. Tu peux relever ou retirer sa limite dans Réglages.",
  key_left: "L’accès est repris, mais la clé de son IA est encore dans le coffre du système, sous le nom Infrarium AI key.", no_store: "Infrarium n’a pas trouvé de coffre sûr pour la clé sur cet ordinateur. Mets la clé dans une variable d’environnement, et donne son nom.", no_key: "La clé de cet agent est introuvable. Retire l’agent, puis ajoute-le à nouveau.", bad_key: "Cela ne ressemble pas à une clé.", no_variable: "La variable d’environnement est vide, ou n’existait pas au démarrage d’Infrarium.",
  ai_cut: "La réponse était trop longue et a été coupée. Pose une question plus précise.", ai_refused: "L’IA a refusé de répondre à cela.", ai_format: "L’IA a répondu d’une façon qu’Infrarium ne comprend pas. Vérifie l’adresse et le format.", ai_unreachable: "L’IA est injoignable.", ai_key: "Le fournisseur d’IA a refusé la clé.",
  ai_busy: "Le fournisseur d’IA dit que trop de choses ont été demandées, ou que le compte n’a plus de crédit.", ai_down: "Le fournisseur d’IA a un problème. Réessaie plus tard.", ai_empty: "L’IA n’a rien répondu. Demande autrement.", too_many_steps: "L’agent a regardé beaucoup de choses sans arriver à une réponse. Pose une question plus précise.", stopped: "Arrêté.",
  same_name: "Un élément du même type porte déjà ce nom ici.", cannot_undo: "Cela ne peut pas être annulé.", already_undone: "C’est déjà annulé.", changed_since: "Quelque chose a changé depuis. Annule d’abord les changements plus récents.", unknown_kind: "Ce type n’est pas connu.",
  other_ai: "Infrarium travaille avec une seule IA, et une autre est choisie. Change-la d’abord.", choose_ai: "Des agents de plusieurs IA ont un accès. Choisis d’abord une seule IA pour Infrarium.", other_agents: "Des agents qui utilisent une autre IA ont encore un accès. Reprends-le d’abord.",
  already_closed: "Ce changement n’attend plus de décision.", from_code: "C’est ce que ferait le code. Change le code, ou relis-le.",
  no_agent: "Cet agent est introuvable.", too_many_agents: "Trop d’agents. Retires-en un d’abord.", too_many_questions: "Trop de questions attendent déjà une réponse.", answered: "Une réponse a déjà été donnée.", invalid_text: "Écris un texte plus court, sans caractères spéciaux.",
  ssh_time: "Le serveur n’a pas répondu à temps.", ssh_no_answer: "Le serveur est injoignable.", ssh_answer: "Le serveur a répondu, mais pas d’une façon qu’Infrarium comprend.", invalid_name: "Il faut un nom de 120 caractères au plus.", unknown_end: "Un lien a besoin de deux bouts différents.", too_many: "Trop d’éléments ont été ajoutés à la main.", unknown_place: "Ce lieu est introuvable.", inside_itself: "Un lieu ne peut pas être placé dans lui-même.",
};
/** What a tool said stays in its own words, after a sentence people can read. */
const QUOTED: Record<string, string> = { ai_said: "Le fournisseur d’IA a répondu", unreadable_code: "Le projet n’a pas pu être lu", compare_failed: "La comparaison a échoué" };

export function explain(p: Schemas["Problem"]): string {
  if (language() !== "fr") return p.message;
  if (QUOTED[p.code]) return `${QUOTED[p.code]} : ${p.message.replace(/^(The project could not be read|The AI provider answered): /, "")}`;
  return PROBLEMS[p.code] ?? p.message;
}
