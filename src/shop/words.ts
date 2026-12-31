export type Lang = "fr" | "en";
const en = {
  simulated: "Simulation, made-up figures", opening: "Opening the world…", lost: "The shop does not answer. What is shown may be old. Trying again…",
  home: "A made-up shop", homeText: "Ask Claude anything about it, or tell it what you want.", understood: "I understood", stays: "Must stay true", how: "How", cost: "Cost", assumed: "I suppose",
  costFrom: (a: number, b: number, top: number) => `≈ $${a} a month today, ≈ $${b} at the end${top > Math.max(a, b) ? `, up to ≈ $${top} on the way` : ""}`,
  go: "Go ahead", agree: "I agree", correct: "To correct something, write to Claude.", noMessage: "Your yes is kept. Write “go ahead” to Claude so that it continues.", errors: "Errors", page: "A page", month: "Cost", perMonth: (n: number) => `≈ $${n} a month`,
  start: "Before", moment: "Moment", follow: "Back to now", back: "Back", up: "See everything", ask: "Ask Claude", tell: (x: string) => `Tell me about ${x}`,
  coming: "being prepared", planned: "planned", going: "will be removed", growing: "will change", busy: (n: number) => `${n}% busy`, visitors: (n: number) => `${n}% of visitors`,  empty: "empty",
  why: "Why", load: "Busy", data: "Data", backup: "With a backup", noBackup: "No backup", steps: (n: number) => `${n} steps`, claude: "Claude is working…",
};
const fr: typeof en = {
  simulated: "Simulation, chiffres inventés", opening: "Ouverture du monde…", lost: "La boutique ne répond pas. L’affichage est peut-être ancien. Nouvel essai…",
  home: "Une boutique inventée", homeText: "Pose une question à Claude, ou dis-lui ce que tu veux.", understood: "J’ai compris", stays: "Doit rester vrai", how: "Comment", cost: "Coût", assumed: "Je suppose",
  costFrom: (a, b, top) => `≈ ${a} $ par mois aujourd’hui, ≈ ${b} $ à la fin${top > Math.max(a, b) ? `, jusqu’à ≈ ${top} $ en chemin` : ""}`,
  go: "Vas-y", agree: "Je suis d’accord", correct: "Pour corriger, écris à Claude.", noMessage: "Ton accord est noté. Écris « vas-y » à Claude pour qu’il continue.", errors: "Erreurs", page: "Une page", month: "Coût", perMonth: (n) => `≈ ${n} $ par mois`,
  start: "Avant", moment: "Moment", follow: "Revenir à maintenant", back: "Retour", up: "Tout voir", ask: "Demander à Claude", tell: (x) => `Parle-moi de ${x}`,
  coming: "en préparation", planned: "prévu", going: "sera supprimé", growing: "va changer", busy: (n) => `occupé à ${n} %`, visitors: (n) => `${n} % des visiteurs`,  empty: "vide",
  why: "Pourquoi", load: "Occupé", data: "Données", backup: "Avec sauvegarde", noBackup: "Sans sauvegarde", steps: (n) => `${n} étapes`, claude: "Claude travaille…",
};
export const wordsIn = (l: Lang) => (l === "fr" ? fr : en);
