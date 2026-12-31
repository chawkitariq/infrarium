// The few words the world says by itself. Every other word comes from the screen that uses it.
const en = { cut: "cut", from: "from", to: "to", noWorld: "This computer cannot draw the world. The list shows the same elements.", enter: (x: string) => `Go into ${x}` };
const fr: typeof en = { cut: "coupé", from: "depuis", to: "vers", noWorld: "Cet ordinateur ne peut pas afficher le monde. La liste montre les mêmes éléments.", enter: (x) => `Entrer dans ${x}` };
export let W = en;
export const sayIn = (lang: "en" | "fr") => void (W = lang === "fr" ? fr : en);
