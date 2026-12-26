import type { Bridge } from "../main/preload";
import type { components } from "./api";
import { explain } from "./words";

declare global {
  interface Window { infrarium: Bridge }
}

export type Schemas = components["schemas"];

export async function call<T>(method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE", path: string, body?: unknown): Promise<T> {
  const r = await fetch(`/api/v1${path}`, { method, body: body === undefined ? undefined : JSON.stringify(body) });
  const data: unknown = await r.json();
  if (!r.ok) throw new Error(explain(data as Schemas["Problem"]));
  return data as T;
}
