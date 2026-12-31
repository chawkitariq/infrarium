// What a reader finds, in the same words for any provider.
import type { ShapeKind } from "./design/world/shapes";

/** What each thing is called, here and in words.ts. */
export type What = "server" | "group" | "containers" | "kubernetes" | "function" | "site" | "database" | "cache" | "table" | "files" | "disk" | "shared" | "entry" | "api" | "domain" | "cdn" | "queue" | "topic" | "images" | "nat" | "address" | "tunnel" | "keyvalue";
export const LOOKS: Record<What, ShapeKind> = { server: "server", group: "server", containers: "app", kubernetes: "app", function: "app", site: "app", database: "database", cache: "database", table: "database", keyvalue: "database", files: "storage", disk: "storage", shared: "storage", images: "storage", entry: "balancer", api: "balancer", domain: "gateway", cdn: "gateway", tunnel: "gateway", nat: "gateway", address: "other", queue: "other", topic: "other" };
export type Fact = "size" | "count" | "engine" | "storage" | "copies" | "backups" | "memory" | "runtime" | "address" | "names" | "access" | "encrypted" | "protected";
export type Alert = "open" | "unused" | "stopped" | "nobackup" | "paused";

export interface Item {
  /** Its own name for the provider, only the same within one kind and region. */
  id: string; what: What; name: string; region: string; net?: string;
  facts: Partial<Record<Fact, string>>; alerts: Alert[];
  /** Other names of it, that something else may use: its ARN, its addresses. */
  aka: string[]; uses: string[]; groups: string[];
}
export interface Net { id: string; name: string; region: string }
/** A rule of a firewall: who may come in, and by which ports. */
export interface Rule { from: string[]; world: boolean; low: number; high: number }
export interface Reading { items: Item[]; nets: Net[]; rules: Record<string, Rule[]>; /** What could not be read, as "topic region". Nothing found there means nothing. */ lacks: { topic: string; region: string; why: string }[]; done: number; total: number }

export const nothing = (): Reading => ({ items: [], nets: [], rules: {}, lacks: [], done: 0, total: 1 });
export const item = (id: string, what: What, name: string | undefined, region: string, more: Partial<Item> = {}): Item => ({ facts: {}, alerts: [], uses: [], groups: [], ...more, id, what, name: name || id, region, aka: [id, ...(more.aka ?? [])].filter(Boolean) });
/** Only what is known: an empty value says nothing. */
export const facts = (f: Partial<Record<Fact, unknown>>) => Object.fromEntries(Object.entries(f).filter(([, v]) => v !== undefined && v !== null && v !== "").map(([k, v]) => [k, String(v)])) as Item["facts"];
