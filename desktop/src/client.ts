import type { Bridge } from "../main/preload";
import type { components } from "./api";

declare global {
  interface Window { infrarium: Bridge }
}

export type Schemas = components["schemas"];

export async function call<T>(method: "GET" | "POST", path: string, body?: unknown): Promise<T> {
  const r = await fetch(`/api/v1${path}`, { method, body: body === undefined ? undefined : JSON.stringify(body) });
  const data: unknown = await r.json();
  if (!r.ok) throw new Error((data as Schemas["Problem"]).message);
  return data as T;
}
