// The engine's own words, in French. words.test.ts keeps this list complete.
import type { Schemas } from "./client";
import { language } from "./text";

export const WORDS: Record<string, string> = {
  "Private network (VPC)": "Réseau privé (VPC)", "Private network": "Réseau privé", Subnet: "Sous-réseau", Server: "Serveur", "Spot server": "Serveur temporaire", "Server group": "Groupe de serveurs",
  "Container cluster": "Groupe de conteneurs", "Container service": "Service de conteneurs", "Kubernetes cluster": "Groupe Kubernetes", "Kubernetes servers": "Serveurs Kubernetes", Function: "Fonction", "Web app": "Application web",
  Database: "Base de données", "Database cluster": "Groupe de bases de données", "Database server": "Serveur de base de données", Table: "Table", Cache: "Cache", Bucket: "Espace de stockage", "Shared files": "Fichiers partagés", Disk: "Disque",
  "Storage account": "Compte de stockage", "Image registry": "Registre d’images", "Load balancer": "Répartiteur de charge", "NAT gateway": "Passerelle NAT", "API gateway": "Passerelle d’API", "Content delivery": "Diffusion de contenu",
  "Private connection (VPN)": "Connexion privée (VPN)", "Domain name": "Nom de domaine", Queue: "File d’attente", Notifications: "Notifications", "Encryption key": "Clé de chiffrement", Secret: "Secret", "Secret store": "Coffre à secrets", "Resource group": "Groupe de ressources",
  Internet: "Internet", "Everyone outside": "Tout l’extérieur", Storage: "Stockage", Gateway: "Passerelle", Network: "Réseau", "Access rules": "Règles d’accès", Identity: "Identité", Other: "Autre",
  "App hosting plan": "Offre d’hébergement", "Bucket setting": "Réglage de l’espace de stockage", "Cache subnets": "Sous-réseaux du cache", "Database content": "Contenu de la base", "Database settings": "Réglages de la base", "Database subnets": "Sous-réseaux de la base",
  "Disk link": "Lien de disque", "Health check": "Contrôle de santé", "Internet gateway": "Passerelle Internet", Listener: "Point d’écoute", "Listener rule": "Règle d’écoute", "Load balancer rule": "Règle de répartition", "NAT gateway link": "Lien de passerelle NAT",
  Name: "Nom", "Network card": "Carte réseau", "Network link": "Lien réseau", "Network rules": "Règles réseau", "Private name": "Nom privé", "Public address": "Adresse publique", "Public address link": "Lien d’adresse publique",
  Route: "Route", "Route table": "Table de routage", "Route table link": "Lien de table de routage", "SSH public key": "Clé SSH publique", "Secret value": "Valeur de secret", "Security group": "Groupe de sécurité", "Security group link": "Lien de groupe de sécurité",
  "Security rule": "Règle de sécurité", "Security rule (in)": "Règle de sécurité (entrée)", "Security rule (out)": "Règle de sécurité (sortie)", "Server template": "Modèle de serveur", "Storage folder": "Dossier de stockage", Target: "Cible", "Target group": "Groupe cible",
  "Network device": "Équipement réseau", Firewall: "Pare-feu", System: "Système", Processors: "Processeurs", Memory: "Mémoire", "Running for (days)": "En marche depuis (jours)",
  Size: "Taille", Engine: "Moteur", Version: "Version", "Storage (GB)": "Stockage (Go)", "Standby copy": "Copie de secours", Encrypted: "Chiffré", "Open to the internet": "Ouvert à Internet", Addresses: "Adresses", Zone: "Zone", Port: "Port", Protocol: "Protocole",
  "From port": "Depuis le port", "To port": "Jusqu’au port", Type: "Type", "Internal only": "Interne seulement", Wanted: "Voulu", Minimum: "Minimum", Maximum: "Maximum", Runtime: "Environnement d’exécution", "Memory (MB)": "Mémoire (Mo)", "Timeout (s)": "Délai (s)",
  "Runs on": "Tourne sur", Billing: "Facturation", "Deletion protection": "Protégé contre la suppression", "Backups kept (days)": "Sauvegardes gardées (jours)", "Skips final backup": "Sans dernière sauvegarde", Destination: "Destination",
  "Can be destroyed with its content": "Peut être supprimé avec son contenu", yes: "oui", no: "non", true: "oui", false: "non",
};

export const word = (w: string) => (language() === "fr" ? WORDS[w] ?? w : w);

const PROBLEMS: Record<string, string> = {
  not_found: "Introuvable.", internal: "Le moteur a rencontré un problème.", invalid: "La demande n’a pas pu être lue.", refused: "Seul un humain peut faire cela.",
  invalid_path: "Il faut le chemin complet d’un dossier.", too_complex: "Ce dossier est trop grand ou trop complexe pour être lu sans risque. Choisis le dossier du projet lui-même.", unreadable: "Ce dossier ne peut pas être lu.",
  unknown_environment: "Cet environnement est introuvable dans le dossier.", unknown_connection: "Cette connexion est introuvable sur cet ordinateur.", two_connections: "Choisis une seule connexion par fournisseur.",
  not_trusted: "Comparer lance le code du projet. Un humain doit d’abord lui faire confiance, et à nouveau quand ce code change.", busy: "Une comparaison est déjà en cours pour ce projet.",
  connection_gone: "Cette connexion n’est plus sur cet ordinateur. Choisis-en une autre.", unknown_host: "Ce nom n’est pas dans ta configuration SSH.", ssh_missing: "Le programme ssh est introuvable sur cet ordinateur.", ssh_key: "Cet ordinateur ne connaît pas encore la clé de ce serveur, ou elle a changé. Connecte-toi une fois dans un terminal et vérifie-la.", ssh_sign_in: "Le serveur a refusé la connexion. Elle doit marcher dans un terminal sans demander de mot de passe.",
  no_agent: "Cet agent est introuvable.", too_many_agents: "Trop d’agents. Retires-en un d’abord.", too_many_questions: "Trop de questions attendent déjà une réponse.", answered: "Une réponse a déjà été donnée.", invalid_text: "Écris un texte plus court, sans caractères spéciaux.",
  ssh_time: "Le serveur n’a pas répondu à temps.", ssh_no_answer: "Le serveur est injoignable.", ssh_answer: "Le serveur a répondu, mais pas d’une façon qu’Infrarium comprend.", invalid_name: "Il faut un nom de 120 caractères au plus.", unknown_end: "Un lien a besoin de deux bouts différents.", too_many: "Trop d’éléments ont été ajoutés à la main.", unknown_place: "Ce lieu est introuvable.", inside_itself: "Un lieu ne peut pas être placé dans lui-même.",
};
/** What a tool said stays in its own words, after a sentence people can read. */
const QUOTED: Record<string, string> = { unreadable_code: "Le projet n’a pas pu être lu", compare_failed: "La comparaison a échoué" };

export function explain(p: Schemas["Problem"]): string {
  if (language() !== "fr") return p.message;
  if (QUOTED[p.code]) return `${QUOTED[p.code]} : ${p.message.replace(/^The project could not be read: /, "")}`;
  return PROBLEMS[p.code] ?? p.message;
}
