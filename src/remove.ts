// How each kind of thing is taken away from AWS: what is kept first, the one command that removes, and how one knows that it is gone.
// These commands are fixed. They only run from Real.approve, which only the button of the person calls.
import { ask, why } from "./aws";
import type { Item, What } from "./items";
import { SAFE, Trouble, wait, words, type Pc } from "./pc";

/** Every command that changes something, and nothing else. */
export const ACTIONS = ["lambda delete-function", "apigatewayv2 delete-api", "ec2 release-address", "ec2 create-snapshot", "ec2 delete-volume", "ec2 create-image", "ec2 terminate-instances", "ec2 delete-nat-gateway", "rds delete-db-instance", "dynamodb create-backup", "dynamodb delete-table", "s3api delete-bucket", "sqs delete-queue", "sns delete-topic", "elbv2 delete-load-balancer"] as const;
type Action = (typeof ACTIONS)[number];
/** What is kept, and what is lost for good. Said in words.ts. */
export type Kept = "code" | "settings" | "snapshot" | "backup" | "image" | "name";
export type Lost = "variables" | "address" | "messages" | "subscribers" | "listeners" | "nothing" | "bucketname" | "newaddress" | "routes";
export type Refusal = "kind" | "provider" | "protected" | "full" | "cluster" | "group" | "gone";

export interface Hand { pc: Pc; key: string; item: Item; /** Where files go, for this deletion */ folder: string[] }
interface Recipe {
  keeps: Kept[]; loses: Lost[];
  /** Why it cannot be done, before anything is proposed. */
  refuse?(h: Hand): Promise<Refusal | undefined>;
  keep(h: Hand): Promise<void>;
  remove(h: Hand): Promise<void>;
  /** Asks whether it is still there. */
  look(h: Hand): Promise<"there" | "going" | "gone">;
}

async function act<T>(h: Hand, action: Action, args: string[], query = "null", limit = 60_000): Promise<T> {
  if (!ACTIONS.includes(action) || !args.every((a) => SAFE.test(a))) throw new Trouble("failed");
  const a = await h.pc.aws([...action.split(" "), ...args, "--query", query, "--profile", h.key, "--region", h.item.region], limit);
  if (!a.ok) throw new Trouble(why(a), words(a.err));
  try { return JSON.parse(a.out.trim() || "null") as T; } catch { return null as T; }
}
/** Questions that are only asked for one thing about to go. */
export const DETAILS: Record<string, string> = {
  // The values of variables may be secrets: only their names are kept.
  "lambda get-function": "{Configuration:Configuration.{FunctionName:FunctionName,Runtime:Runtime,Handler:Handler,Role:Role,MemorySize:MemorySize,Timeout:Timeout,Architectures:Architectures,PackageType:PackageType,Layers:Layers[].Arn,VpcConfig:VpcConfig,VariableNames:keys(not_null(Environment.Variables,`{}`))}}",
  "lambda get-policy": "Policy", "lambda list-event-source-mappings": "EventSourceMappings[].{Source:EventSourceArn,BatchSize:BatchSize,State:State}",
  "apigatewayv2 get-api": "{Name:Name,ProtocolType:ProtocolType,CorsConfiguration:CorsConfiguration}", "apigatewayv2 get-routes": "Items[].{RouteKey:RouteKey,Target:Target,AuthorizationType:AuthorizationType}", "apigatewayv2 get-integrations": "Items[].{IntegrationId:IntegrationId,IntegrationType:IntegrationType,IntegrationUri:IntegrationUri,IntegrationMethod:IntegrationMethod,PayloadFormatVersion:PayloadFormatVersion,TimeoutInMillis:TimeoutInMillis}", "apigatewayv2 get-stages": "Items[].{StageName:StageName,AutoDeploy:AutoDeploy}",
  "ec2 describe-volumes": "Volumes[].State", "ec2 describe-addresses": "Addresses[].AllocationId", "ec2 describe-instances": "Reservations[].Instances[].State.Name", "ec2 describe-instance-attribute": "DisableApiTermination.Value", "ec2 describe-nat-gateways": "NatGateways[].State", "ec2 describe-snapshots": "Snapshots[].State", "ec2 describe-images": "Images[].State",
  "rds describe-db-instances": "DBInstances[].DBInstanceStatus", "dynamodb describe-table": "Table.{State:TableStatus,Protected:DeletionProtectionEnabled}", "dynamodb describe-backup": "BackupDescription.BackupDetails.BackupStatus",
  "s3api list-object-versions": "length([Versions,DeleteMarkers][][])", "s3api head-bucket": "BucketRegion", "sqs get-queue-attributes": "Attributes", "sns get-topic-attributes": "Attributes.TopicArn", "elbv2 describe-load-balancers": "LoadBalancers[].State.Code", "elbv2 describe-listeners": "Listeners[].{Port:Port,Protocol:Protocol,Targets:DefaultActions[].TargetGroupArn}",
};
const detail = <T>(h: Hand, question: string, args: string[]) => ask<T>(h.pc, h.key, h.item.region, question, args, DETAILS[question]);
const note = (h: Hand, name: string, what: unknown) => h.pc.save([...h.folder, `${name}.json`], JSON.stringify(what, null, 2));
/** There, unless the provider says that it is not. Any other trouble stays one. */
const state = async (get: () => Promise<string | undefined>): Promise<"there" | "going" | "gone"> => {
  try { const s = await get(); return s === undefined || /^(deleted|terminated)$/i.test(s) ? "gone" : /^(deleting|shutting-down)$/i.test(s) ? "going" : "there"; } catch (e) { if (e instanceof Trouble && e.why === "gone") return "gone"; throw e; }
};
/** A copy is only a copy once the provider has finished it. */
async function ready(get: () => Promise<string | undefined>, good: RegExp, tries = 120, pause = 10_000) {
  for (let n = 0; n < tries; n++) { const s = await get(); if (s && good.test(s)) return; if (s && /error|fail/i.test(s)) break; await wait(pause); }
  throw new Trouble("time");
}
const stamp = () => new Date().toISOString().slice(0, 16).replace(/\D/g, ""), plain = (s: string) => s.replace(/[^A-Za-z0-9-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60) || "copie";

export const RECIPES: Partial<Record<What, Recipe>> = {
  function: {
    keeps: ["code", "settings"], loses: ["variables"],
    keep: async (h) => {
      const f = await detail<{ Configuration: { PackageType?: string } }>(h, "lambda get-function", ["--function-name", h.item.id]);
      const policy = await detail<string | null>(h, "lambda get-policy", ["--function-name", h.item.id]).catch((e: unknown) => { if (e instanceof Trouble && e.why === "gone") return null; throw e; });
      const from = await detail<unknown[]>(h, "lambda list-event-source-mappings", ["--function-name", h.item.id]);
      await note(h, "fonction", { ...f.Configuration, Policy: policy ? (JSON.parse(policy) as unknown) : null, EventSourceMappings: from });
      if (f.Configuration.PackageType !== "Image") {
        // This address is signed. Hiding what looks like a key in it, as everywhere else, would break it: it is used as it is, at once, and never kept or shown.
        const a = await h.pc.aws(["lambda", "get-function", "--function-name", h.item.id, "--query", "Code.Location", "--profile", h.key, "--region", h.item.region]);
        if (!a.ok) throw new Trouble(why(a), words(a.err));
        await h.pc.download(String(JSON.parse(a.out)), await h.pc.place([...h.folder, "code.zip"]));
      }
    },
    remove: (h) => act(h, "lambda delete-function", ["--function-name", h.item.id]),
    look: (h) => state(async () => { await detail(h, "lambda get-function", ["--function-name", h.item.id]); return "there"; }),
  },
  api: {
    keeps: ["settings"], loses: ["newaddress"],
    keep: async (h) => {
      const id = ["--api-id", h.item.id];
      const [api, routes, integrations, stages] = await Promise.all([detail(h, "apigatewayv2 get-api", id), detail(h, "apigatewayv2 get-routes", id), detail(h, "apigatewayv2 get-integrations", id), detail(h, "apigatewayv2 get-stages", id)]);
      await note(h, "api", { api, routes, integrations, stages });
    },
    remove: (h) => act(h, "apigatewayv2 delete-api", ["--api-id", h.item.id]),
    look: (h) => state(async () => { await detail(h, "apigatewayv2 get-api", ["--api-id", h.item.id]); return "there"; }),
  },
  address: { keeps: [], loses: ["address"], keep: async () => {}, remove: (h) => act(h, "ec2 release-address", ["--allocation-id", h.item.id]), look: (h) => state(async () => (await detail<string[]>(h, "ec2 describe-addresses", ["--allocation-ids", h.item.id]))[0]) },
  disk: {
    keeps: ["snapshot"], loses: [],
    keep: async (h) => {
      const id = await act<string>(h, "ec2 create-snapshot", ["--volume-id", h.item.id, "--description", `Infrarium-${h.item.id}`], "SnapshotId", 60_000);
      await note(h, "copie", { snapshot: id, volume: h.item.id, region: h.item.region });
      await ready(async () => (await detail<string[]>(h, "ec2 describe-snapshots", ["--snapshot-ids", id]))[0], /^completed$/);
    },
    remove: (h) => act(h, "ec2 delete-volume", ["--volume-id", h.item.id]),
    look: (h) => state(async () => (await detail<string[]>(h, "ec2 describe-volumes", ["--volume-ids", h.item.id]))[0]),
  },
  server: {
    keeps: ["image"], loses: ["address"],
    refuse: async (h) => ((await detail<boolean>(h, "ec2 describe-instance-attribute", ["--instance-id", h.item.id, "--attribute", "disableApiTermination"])) ? "protected" : undefined),
    keep: async (h) => {
      const id = await act<string>(h, "ec2 create-image", ["--instance-id", h.item.id, "--name", `infrarium-${plain(h.item.id)}-${stamp()}`, "--no-reboot"], "ImageId");
      await note(h, "copie", { image: id, server: h.item.id, name: h.item.name, facts: h.item.facts, region: h.item.region });
      await ready(async () => (await detail<string[]>(h, "ec2 describe-images", ["--image-ids", id]))[0], /^available$/);
    },
    remove: (h) => act(h, "ec2 terminate-instances", ["--instance-ids", h.item.id]),
    look: (h) => state(async () => (await detail<string[]>(h, "ec2 describe-instances", ["--instance-ids", h.item.id]))[0]),
  },
  nat: { keeps: [], loses: ["routes"], keep: async () => {}, remove: (h) => act(h, "ec2 delete-nat-gateway", ["--nat-gateway-id", h.item.id]), look: (h) => state(async () => (await detail<string[]>(h, "ec2 describe-nat-gateways", ["--nat-gateway-ids", h.item.id]))[0]) },
  database: {
    keeps: ["snapshot"], loses: [],
    refuse: async (h) => (h.item.facts.protected === "true" ? "protected" : !h.item.facts.storage ? "cluster" : undefined),
    // AWS makes the last copy itself, and does not remove the database without it.
    keep: async (h) => void (await note(h, "copie", { snapshot: last(h.item), database: h.item.id, facts: h.item.facts, region: h.item.region })),
    remove: (h) => act(h, "rds delete-db-instance", ["--db-instance-identifier", h.item.id, "--no-skip-final-snapshot", "--final-db-snapshot-identifier", last(h.item), "--no-delete-automated-backups"]),
    look: (h) => state(async () => (await detail<string[]>(h, "rds describe-db-instances", ["--db-instance-identifier", h.item.id]))[0]),
  },
  table: {
    keeps: ["backup"], loses: [],
    refuse: async (h) => ((await detail<{ Protected?: boolean }>(h, "dynamodb describe-table", ["--table-name", h.item.id])).Protected ? "protected" : undefined),
    keep: async (h) => {
      const arn = await act<string>(h, "dynamodb create-backup", ["--table-name", h.item.id, "--backup-name", `infrarium-${stamp()}`], "BackupDetails.BackupArn");
      await note(h, "copie", { backup: arn, table: h.item.id, region: h.item.region });
      await ready(() => detail<string>(h, "dynamodb describe-backup", ["--backup-arn", arn]), /^AVAILABLE$/);
    },
    remove: (h) => act(h, "dynamodb delete-table", ["--table-name", h.item.id]),
    look: (h) => state(async () => (await detail<{ State: string }>(h, "dynamodb describe-table", ["--table-name", h.item.id])).State),
  },
  files: {
    keeps: [], loses: ["bucketname"],
    // Only when nothing is in it, old versions included. AWS refuses it otherwise too.
    refuse: async (h) => ((await detail<number | null>(h, "s3api list-object-versions", ["--bucket", h.item.id, "--max-items", "1"])) ? "full" : undefined),
    keep: async () => {}, remove: (h) => act(h, "s3api delete-bucket", ["--bucket", h.item.id]), look: (h) => state(async () => { await detail(h, "s3api head-bucket", ["--bucket", h.item.id]); return "there"; }),
  },
  queue: { keeps: ["settings"], loses: ["messages"], keep: async (h) => void (await note(h, "file", await detail(h, "sqs get-queue-attributes", ["--queue-url", h.item.id, "--attribute-names", "All"]))), remove: (h) => act(h, "sqs delete-queue", ["--queue-url", h.item.id]), look: (h) => state(async () => { await detail(h, "sqs get-queue-attributes", ["--queue-url", h.item.id, "--attribute-names", "QueueArn"]); return "there"; }) },
  topic: { keeps: ["name"], loses: ["subscribers"], keep: async (h) => void (await note(h, "notifications", { arn: h.item.id })), remove: (h) => act(h, "sns delete-topic", ["--topic-arn", h.item.id]), look: (h) => state(async () => { await detail(h, "sns get-topic-attributes", ["--topic-arn", h.item.id]); return "there"; }) },
  entry: {
    keeps: ["settings"], loses: ["newaddress"],
    keep: async (h) => void (await note(h, "entree", { name: h.item.name, listeners: await detail(h, "elbv2 describe-listeners", ["--load-balancer-arn", h.item.id]) })),
    remove: (h) => act(h, "elbv2 delete-load-balancer", ["--load-balancer-arn", h.item.id]), look: (h) => state(async () => (await detail<string[]>(h, "elbv2 describe-load-balancers", ["--load-balancer-arns", h.item.id]))[0]),
  },
};
function last(i: Item) { return `infrarium-${plain(i.id)}-derniere`; }
