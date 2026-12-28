// What makes the journey, for the prototype only: what is found on the computer, the format of the code, and code written from what exists.
import type { Sure } from "../src/ds/world/layout";
import { places, type Change, type Thing } from "./data";

/** Accesses the person already has on this computer. Each opens one place of the world. */
export const FOUND_HERE = [
  { id: "ca", name: "AWS", text: "Compte « boutique », par la CLI AWS" },
  { id: "cb", name: "Azure", text: "Abonnement « interne », par la CLI Azure" },
  { id: "vps", name: "Hébergeur VPS", text: "Serveur « vitrine », par SSH" },
  { id: "bureau", name: "Bureau de Paris", text: "Serveur « fichiers », par SSH" },
];
export const EVERYWHERE = FOUND_HERE.map((f) => f.id);

const parent = (id: string) => places.find((p) => p.id === id)?.parent;
export const rootOf = (place: string): string => { let at = place; while (parent(at)) at = parent(at)!; return at; };

/** The provider's own format, where there is one. The inside of a server is always described by Ansible. */
const OWN: Record<string, string> = { ca: "CloudFormation", cb: "Bicep" };
export const formats = (place: string) => { const own = OWN[rootOf(place)]; return own ? ["OpenTofu", own] : ["Ansible"]; };
/** The format is chosen once for each cloud or server, and kept. */
export const formatOf = (chosen: Record<string, string>, place: string) => chosen[rootOf(place)] ?? formats(place)[0]!;
export const fileOf = (place: string, format: string) => `${{ ca: "aws", cb: "interne", vps: "vitrine", bureau: "fichiers" }[rootOf(place)] ?? "code"}.${{ OpenTofu: "tf", Bicep: "bicep", CloudFormation: "yaml" }[format] ?? "yml"}`;

export const sureOf = (c: Change): Sure => (c.script ? "unknown" : "calculated");
export const sureText = (c: Change) => (c.script ? "Effet inconnu à l’avance" : `Calculé par ${c.how}`);
export const cutsOf = (c: Change) => [...(c.cuts ?? []), ...(c.keep && !c.keep.on ? [c.keep.cut] : [])];
export const hitsOf = (c: Change) => [...(c.hits ?? []), ...(c.keep && !c.keep.on ? [c.keep.hit] : [])];

/** The commands of the provider's own tools that this change comes down to. */
export function commandsOf(c: Change): string {
  if (c.how === "Ansible") return "ansible-playbook --check --diff serveur.yml\nansible-playbook serveur.yml";
  if (c.how === "CloudFormation") return "aws cloudformation create-change-set …\naws cloudformation execute-change-set …";
  if (c.how === "Bicep") return "az deployment group what-if …\naz deployment group create …";
  return "tofu plan -out=changement\ntofu apply changement";
}

const TYPES: Record<string, [tofu: string, own: string]> = { tw: ["aws_instance", "AWS::EC2::Instance"], td: ["aws_db_instance", "AWS::RDS::DBInstance"], app: ["azurerm_linux_web_app", "Microsoft.Web/sites@2023-12-01"], st: ["azurerm_storage_account", "Microsoft.Storage/storageAccounts@2023-05-01"] };
const plain = (t: Thing, by: string) => t.name.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/ /g, by);
/** The code written from what exists. A look at it, not the whole. */
export function codeOf(list: Thing[], format: string): string {
  return list.map((t) => {
    if (format === "Ansible") return `- name: ${t.name}\n  hosts: ${plain(t, "-")}\n  roles: [${t.kind === "storage" ? "partages, sauvegarde" : "nginx, site"}]`;
    const [tofu, own] = TYPES[t.id] ?? (rootOf(t.place) === "cb" ? ["azurerm_resource", "Microsoft.Web/sites@2023-12-01"] : ["aws_instance", "AWS::EC2::Instance"]);
    if (format === "Bicep") return `resource ${plain(t, "_")} '${own}' = {\n  name: '${plain(t, "-")}'\n  location: 'francecentral'\n}`;
    if (format === "CloudFormation") return `${t.name.replace(/ (.)/g, (_, x: string) => x.toUpperCase())}:\n  Type: ${own}\n  DeletionPolicy: Retain`;
    return `import {\n  to = ${tofu}.${plain(t, "_")}\n  id = "${plain(t, "-")}"\n}`;
  }).join("\n\n");
}
