// The move of the shop to Frankfurt, as Claude could propose it. For the tests.
const add = (id: string, name: string, kind: string, size?: string) => ({ do: "add", id, name, kind, size, place: "francfort", why: "Servir la boutique depuis Francfort" });
const share = (n: number) => [{ do: "visitors", from: "domain", shares: { "paris-entry": 100 - n, "f-entry": n } }];
export const move = {
  request: "Déplace ma boutique", understood: "La boutique tourne à Francfort sans coupure.", must_stay_true: "Aucune commande perdue.", how: "Petit à petit.", assumed: "Clients en Europe.",
  steps: [
    { title: "Francfort se prépare", text: "Personne n’y va encore.", do: [{ do: "add_place", id: "francfort", name: "AWS Francfort" }, add("f-entry", "Entrée", "entry"), add("f-shop", "Boutique", "server", "M"), add("f-orders", "Commandes", "database", "M"), add("f-images", "Images", "storage"), ...[["f-entry", "f-shop"], ["f-shop", "f-orders"], ["f-shop", "f-images"], ["domain", "f-entry"]].map(([from, to]) => ({ do: "link", from, to })), { do: "copy_data", from: "paris-orders", to: "f-orders" }, { do: "copy_data", from: "paris-images", to: "f-images" }] },
    { title: "La moitié passe", text: "Claude compare.", do: share(50) }, { title: "Tout le monde passe", text: "Paris reste prêt.", do: share(100) },
    { title: "Supprimer Paris ?", text: "Une sauvegarde est gardée.", button: "Supprimer Paris", do: [{ do: "backup", id: "paris-orders" }, { do: "unlink", from: "domain", to: "paris-entry" }, ...["entry", "shop", "orders", "images"].map((x) => ({ do: "remove", id: `paris-${x}` }))] },
  ],
};
