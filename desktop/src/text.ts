// Every word of the interface, in each language. The engine speaks English;
// its own words are translated in words.ts.
export type Lang = "en" | "fr";

const en = {
  world: "World", settings: "Settings", menu: "Menu", readOnly: "Read only", all: "Everything",
  search: "Search everywhere", searchNone: "Nothing has this name.", view: "View", list: "List", access: "Who can reach what",
  filter: "Show", filterAll: "Everything", filterProject: "Project and environment", filterProvider: "Provider",
  named: (what: string, name: string) => `${what}: ${name}`,
  overview: "See it all", zoomIn: "Closer", zoomOut: "Farther", up: "Go up one level", add: "Add",
  path: "Where you are", details: "Details", close: "Close",
  places: (n: number) => `${n} ${n === 1 ? "place" : "places"}`, things: (n: number) => `${n} ${n === 1 ? "element" : "elements"}`,
  resources: (n: number) => `${n} ${n === 1 ? "resource" : "resources"} in code`,
  suggested: (n: number) => `${n} ${n === 1 ? "suggestion" : "suggestions"} to confirm`,
  unreadable: (n: number) => `${n} ${n === 1 ? "source" : "sources"} could not be read`,
  unmeasured: "Health is not measured yet.", readAt: (t: string) => `Oldest reading: ${t}.`,
  filtered: "Filtered", hidden: "This filter hides everything here.", showAll: "Show everything", emptyLevel: "Nothing is here yet.",
  noWorld: "Your world is empty", noWorldText: "Add a folder that describes some of your infrastructure. It is only read.",
  noDraw: "This computer could not draw the world. The list shows everything.",
  paths: "Possible paths", pathsText: "Dashed arrows show where your code sends traffic. This is not measured traffic.",
  accessText: "Orange arrows show the ports your rules open.", toward: (x: string) => `To ${x}`,
  noNetwork: "No network", outsideNetwork: "Outside the network", unknownNetwork: "Network not known", zoneName: (x: string) => `Zone ${x}`, unknownZone: "Zone not known",
  name: "Name", what: "What it is", state: "State", where: "Where", allThings: (n: number) => `${n} ${n === 1 ? "element" : "elements"} at this level and below`,
  enter: "Go inside", inside: "Inside", contains: "Contains", belongs: "Belongs to", links: "Links", rules: "Rules",
  accepts: (port: string) => `Accepts port ${port} from`, portUnknown: "not known", role: "Role", technical: "Name in the code", written: "Written in", address: "Address in the code",
  shownIn: "Shown in the world as part of", nDetails: (n: number) => `${n} ${n === 1 ? "detail" : "details"}`, notBuilt: "Health, cost and history are not built yet.",
  suggestion: "Suggestion", byHand: "Added by hand", readFrom: "Read from",
  sources: "Sources", sourcesHere: "Where this comes from", source: "Source",
  compared: (t: string) => `Compared with what exists, ${t}.`, notCompared: (t: string) => `Read from your files, ${t}. Not compared with what exists.`,
  stale: "Could not be read the last time. What you see is older.",
  notes: (n: number) => `${n} ${n === 1 ? "note" : "notes"} about what could not be read`,
  connection: (p: string) => `Connection (${p})`, ownSetting: "The project’s own setting",
  compare: "Compare with what exists", trustCompare: "I trust this project, compare", reread: "Read the files again", remove: "Remove from Infrarium",
  removeText: "Infrarium forgets this source. Your files and your infrastructure do not change.", removeYes: "Remove it", cancel: "Cancel",
  comparing: "Comparing. The first time, this downloads your project’s providers.", reading: "Reading…", compareText: "Comparing works in a private copy. It creates, changes and destroys nothing.",
  toolMissing: "To compare, install OpenTofu or Terraform on this computer, then open Infrarium again. Everything else works without it.",
  addTitle: "Add to your world", addText: "Choose a folder with OpenTofu or Terraform code, for any provider. It is only read: nothing runs and nothing changes.",
  folder: "Folder", toolFound: "Tool found", inCode: "Resources in code", environment: "Environment", noProject: "No OpenTofu or Terraform project was found in this folder.",
  choose: "Choose a folder", chooseOther: "Choose another folder", import: "Add, read only", back: "Back to the world",
  language: "Language", found: "Found on this computer", foundText: "Infrarium saves these names, never the keys. Finding one does not connect to it.",
  connections: "Connections", hosts: "SSH hosts", none: "None found", tools: "Tools", notFound: "Not found", version: "Version",
  data: "Your data", dataText: "Everything stays on this computer. Infrarium sends nothing by itself.",
  sourcesText: "Trust allows a project’s own code to run on this computer when you compare. It ends when that code changes.", trusted: "Trusted", notTrusted: "Not trusted", noSource: "No source yet.", open: "Show",
  kind: { group: "Group", site: "Site", host: "Host", cloud: "Cloud", account: "Account", region: "Region", service: "Service" } as Record<string, string>,
  life: {
    declared: "In your code, not compared yet", present: "Exists as in your code", create: "In your code, does not exist yet",
    update: "Exists, but differs from your code", replace: "Exists, your code would replace it", delete: "Exists, but is not in your code",
  } as Record<string, string>,
  sure: { live: "Live", delayed: "Checked, may be older", declared: "From your code", planned: "Planned", simulated: "Simulated", estimated: "Estimated" } as Record<string, string>,
};
export type Text = typeof en;

const s = (n: number) => (n > 1 ? "s" : "");
const fr: Text = {
  world: "Monde", settings: "Réglages", menu: "Menu", readOnly: "Lecture seule", all: "Tout",
  search: "Rechercher partout", searchNone: "Rien ne porte ce nom.", view: "Vue", list: "Liste", access: "Qui peut joindre quoi",
  filter: "Afficher", filterAll: "Tout", filterProject: "Projet et environnement", filterProvider: "Fournisseur",
  named: (what, name) => `${what} : ${name}`,
  overview: "Tout voir", zoomIn: "S’approcher", zoomOut: "S’éloigner", up: "Remonter d’un niveau", add: "Ajouter",
  path: "Où tu es", details: "Détail", close: "Fermer",
  places: (n) => `${n} lieu${n > 1 ? "x" : ""}`, things: (n) => `${n} élément${s(n)}`,
  resources: (n) => `${n} ressource${s(n)} dans le code`,
  suggested: (n) => `${n} suggestion${s(n)} à confirmer`,
  unreadable: (n) => `${n} source${s(n)} illisible${s(n)}`,
  unmeasured: "L’état de santé n’est pas encore mesuré.", readAt: (t) => `Lecture la plus ancienne : ${t}.`,
  filtered: "Filtré", hidden: "Ce filtre cache tout ce qui est ici.", showAll: "Tout afficher", emptyLevel: "Il n’y a encore rien ici.",
  noWorld: "Ton monde est vide", noWorldText: "Ajoute un dossier qui décrit une partie de ton infrastructure. Il est seulement lu.",
  noDraw: "Cet ordinateur n’a pas pu dessiner le monde. La liste montre tout.",
  paths: "Chemins possibles", pathsText: "Les flèches en tirets montrent où ton code envoie le trafic. Ce n’est pas un trafic mesuré.",
  accessText: "Les flèches orange montrent les ports ouverts par tes règles.", toward: (x) => `Vers ${x}`,
  noNetwork: "Sans réseau", outsideNetwork: "Hors du réseau", unknownNetwork: "Réseau inconnu", zoneName: (x) => `Zone ${x}`, unknownZone: "Zone inconnue",
  name: "Nom", what: "Ce que c’est", state: "État", where: "Où", allThings: (n) => `${n} élément${s(n)} à ce niveau et en dessous`,
  enter: "Entrer", inside: "Dans", contains: "Contient", belongs: "Appartient à", links: "Liens", rules: "Règles",
  accepts: (port) => `Accepte le port ${port} depuis`, portUnknown: "inconnu", role: "Rôle", technical: "Nom dans le code", written: "Écrit dans", address: "Adresse dans le code",
  shownIn: "Visible dans le monde avec", nDetails: (n) => `${n} détail${s(n)}`, notBuilt: "La santé, le coût et l’historique n’existent pas encore.",
  suggestion: "Suggestion", byHand: "Ajouté à la main", readFrom: "Lu dans",
  sources: "Sources", sourcesHere: "D’où cela vient", source: "Source",
  compared: (t) => `Comparé avec ce qui existe, ${t}.`, notCompared: (t) => `Lu dans tes fichiers, ${t}. Pas encore comparé avec ce qui existe.`,
  stale: "Illisible la dernière fois. Ce que tu vois est plus ancien.",
  notes: (n) => `${n} remarque${s(n)} sur ce qui n’a pas pu être lu`,
  connection: (p) => `Connexion (${p})`, ownSetting: "Le réglage du projet",
  compare: "Comparer avec ce qui existe", trustCompare: "Je fais confiance à ce projet, comparer", reread: "Relire les fichiers", remove: "Retirer d’Infrarium",
  removeText: "Infrarium oublie cette source. Tes fichiers et ton infrastructure ne changent pas.", removeYes: "Retirer", cancel: "Annuler",
  comparing: "Comparaison en cours. La première fois, les connecteurs du projet sont téléchargés.", reading: "Lecture…", compareText: "La comparaison se fait dans une copie privée. Elle ne crée, ne modifie et ne supprime rien.",
  toolMissing: "Pour comparer, installe OpenTofu ou Terraform sur cet ordinateur, puis rouvre Infrarium. Tout le reste fonctionne sans.",
  addTitle: "Ajouter à ton monde", addText: "Choisis un dossier avec du code OpenTofu ou Terraform, quel que soit le fournisseur. Il est seulement lu : rien n’est lancé ni modifié.",
  folder: "Dossier", toolFound: "Outil trouvé", inCode: "Ressources dans le code", environment: "Environnement", noProject: "Aucun projet OpenTofu ou Terraform dans ce dossier.",
  choose: "Choisir un dossier", chooseOther: "Choisir un autre dossier", import: "Ajouter en lecture seule", back: "Revenir au monde",
  language: "Langue", found: "Trouvé sur cet ordinateur", foundText: "Infrarium garde ces noms, jamais les clés. En trouver un ne s’y connecte pas.",
  connections: "Connexions", hosts: "Serveurs SSH", none: "Rien trouvé", tools: "Outils", notFound: "Introuvable", version: "Version",
  data: "Tes données", dataText: "Tout reste sur cet ordinateur. Infrarium n’envoie rien de lui-même.",
  sourcesText: "La confiance autorise le code d’un projet à s’exécuter sur cet ordinateur quand tu compares. Elle prend fin quand ce code change.", trusted: "De confiance", notTrusted: "Sans confiance", noSource: "Aucune source.", open: "Voir",
  kind: { group: "Groupe", site: "Site", host: "Hébergeur", cloud: "Cloud", account: "Compte", region: "Région", service: "Service" },
  life: {
    declared: "Dans ton code, pas encore comparé", present: "Existe comme dans ton code", create: "Dans ton code, n’existe pas encore",
    update: "Existe, mais diffère de ton code", replace: "Existe, ton code le remplacerait", delete: "Existe, mais n’est pas dans ton code",
  },
  sure: { live: "En direct", delayed: "Vérifié, peut dater", declared: "D’après ton code", planned: "Prévu", simulated: "Simulé", estimated: "Estimé" },
};

let lang: Lang = "en";
export let T: Text = en;
export function speak(l: Lang) {
  lang = l;
  T = l === "fr" ? fr : en;
  if (typeof document !== "undefined") document.documentElement.lang = l;
}
export const language = () => lang;
export const time = (t: string) => new Date(t).toLocaleString(lang, { dateStyle: "medium", timeStyle: "short" });
