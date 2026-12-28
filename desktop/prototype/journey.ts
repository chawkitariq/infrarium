// What makes the journey, for the prototype only: what is found on the computer, how a change is made, and code written from what exists.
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

/** The provider's own format, where there is one. */
const OWN: Record<string, string> = { ca: "CloudFormation", cb: "Bicep" };
export const formats = (place: string) => ["OpenTofu", ...(OWN[rootOf(place)] ? [OWN[rootOf(place)]!] : [])];
/** The ways to make something here. A place already described in one format stays in it. */
export const ways = (place: string, things: Thing[]) => {
  const now = things.find((t) => t.place === place && t.made && t.made !== "direct")?.made;
  return [...(now ? [now] : formats(place)).map((f) => ({ value: f, label: `En code, ${f}` })), { value: "direct", label: "À la volée" }];
};
/** What was chosen for the nearest place around. Code is advised where nothing was chosen. */
export const wayOf = (chosen: Record<string, string>, place: string): string => { for (let at: string | undefined = place; at; at = parent(at)) if (chosen[at]) return chosen[at]!; return "OpenTofu"; };

export const sureOf = (c: Change): Sure => (c.script ? "unknown" : c.how === "direct" ? "estimated" : "calculated");
export const sureText = (c: Change) => (c.script ? "Effet inconnu à l’avance" : c.how === "direct" ? "≈ Estimé par Infrarium" : `Calculé par ${c.how}`);
export const cutsOf = (c: Change) => [...(c.cuts ?? []), ...(c.keep && !c.keep.on ? [c.keep.cut] : [])];
export const hitsOf = (c: Change) => [...(c.hits ?? []), ...(c.keep && !c.keep.on ? [c.keep.hit] : [])];

/** The commands of the provider's own tools that this change comes down to. */
export function commandsOf(c: Change, root: string): string {
  if (c.script) return c.script;
  if (c.how === "OpenTofu") return "tofu plan -out=changement\ntofu apply changement";
  if (c.how === "CloudFormation") return "aws cloudformation create-change-set …\naws cloudformation execute-change-set …";
  if (c.how === "Bicep") return "az deployment group what-if …\naz deployment group create …";
  if (c.id.startsWith("shut")) return c.keep?.on ? "az webapp config access-restriction add \\\n  -g interne -n outil-interne --priority 100 \\\n  --action Allow --ip-address 203.0.113.7/32" : "az resource update -g interne -n outil-interne \\\n  --resource-type Microsoft.Web/sites \\\n  --set properties.publicNetworkAccess=Disabled";
  const a = root === "cb", made: Partial<Record<Thing["kind"], string>> = a ? { server: "az vm create …", app: "az webapp create …", database: "az postgres flexible-server create …", storage: "az storage account create …" } : { server: "aws ec2 run-instances …", app: "aws apprunner create-service …", database: "aws rds create-db-instance …", storage: "aws s3api create-bucket …", balancer: "aws elbv2 create-load-balancer …", firewall: "aws ec2 create-security-group …" };
  return c.adds.map((t) => made[t.kind]).filter(Boolean).join("\n") || (a ? "az resource update …" : "aws ec2 modify-instance-attribute …");
}

const TYPES: Record<string, [tofu: string, own: string]> = { tw: ["aws_instance", "AWS::EC2::Instance"], td: ["aws_db_instance", "AWS::RDS::DBInstance"], app: ["azurerm_linux_web_app", "Microsoft.Web/sites@2023-12-01"], st: ["azurerm_storage_account", "Microsoft.Storage/storageAccounts@2023-05-01"] };
const plain = (t: Thing, by: string) => t.name.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/ /g, by);
/** The code written from what exists. A look at it, not the whole. */
export function codeOf(list: Thing[], format: string): string {
  return list.map((t) => {
    const [tofu, own] = TYPES[t.id] ?? (rootOf(t.place) === "cb" ? ["azurerm_resource", "Microsoft.Web/sites@2023-12-01"] : ["aws_instance", "AWS::EC2::Instance"]);
    if (format === "Bicep") return `resource ${plain(t, "_")} '${own}' = {\n  name: '${plain(t, "-")}'\n  location: 'francecentral'\n}`;
    if (format === "CloudFormation") return `${t.name.replace(/ (.)/g, (_, x: string) => x.toUpperCase())}:\n  Type: ${own}\n  DeletionPolicy: Retain`;
    return `import {\n  to = ${tofu}.${plain(t, "_")}\n  id = "${plain(t, "-")}"\n}`;
  }).join("\n\n");
}
