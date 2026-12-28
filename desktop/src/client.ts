import type { Bridge } from "../main/preload";
import type { components } from "./api";
import { explain } from "./words";

declare global {
  interface Window { infrarium: Bridge }
}

export type Schemas = components["schemas"];

/** What went wrong, with the word that programs use for it. */
export type Failure = Error & { code?: string };

export async function call<T>(method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE", path: string, body?: unknown): Promise<T> {
  const r = await fetch(`/api/v1${path}`, { method, body: body === undefined ? undefined : JSON.stringify(body) });
  const data: unknown = await r.json();
  if (!r.ok) throw Object.assign(new Error(explain(data as Schemas["Problem"])), { code: (data as Schemas["Problem"]).code }) satisfies Failure;
  return data as T;
}
