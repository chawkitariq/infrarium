// The few words the components say by themselves. Every other word comes from the screen that uses them.
const en = {
  close: "Close", escape: "Esc", chosen: "(chosen)", done: "Done", stopped: "Stopped here", cut: "cut", where: "Where you are", near: "Nearby", fold: (x: string) => `Close ${x}`, unfold: (x: string) => `Open ${x}`,
  find: "Search or act", findText: "An element, a place or an action", results: "Results", nothing: (x: string) => `Nothing matches “${x}”.`,
  noWorld: "This computer cannot draw the world. The list shows the same elements.", to: "to", from: "from", enter: (x: string) => `Go into ${x}`,
};
const fr: typeof en = {
  close: "Fermer", escape: "Échap", chosen: "(choisi)", done: "Fait", stopped: "Arrêté ici", cut: "coupé", where: "Où tu es", near: "À côté", fold: (x) => `Replier ${x}`, unfold: (x) => `Déplier ${x}`,
  find: "Rechercher ou agir", findText: "Un élément, un lieu ou une action", results: "Résultats", nothing: (x) => `Rien ne correspond à « ${x} ».`,
  noWorld: "Cet ordinateur ne peut pas afficher le monde. La liste montre les mêmes éléments.", to: "vers", from: "depuis", enter: (x) => `Entrer dans ${x}`,
};
export let W = en;
export const sayIn = (lang: "en" | "fr") => void (W = lang === "fr" ? fr : en);
