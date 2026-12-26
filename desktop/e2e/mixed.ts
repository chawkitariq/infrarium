import { cpSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const fixtures = join(import.meta.dirname, "..", "..", "fixtures");

/** An office, a rented server and two clouds, added to a running engine as a person would. */
export async function mixed(data: string) {
  const { url } = JSON.parse(readFileSync(join(data, "engine", "engine.json"), "utf8")) as { url: string };
  const token = readFileSync(join(data, "engine", "human.token"), "utf8");
  const post = async (path: string, body: object) => {
    const r = await fetch(`${url}/v1${path}`, { method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" }, body: JSON.stringify(body) });
    if (!r.ok) throw new Error(await r.text());
    return (await r.json()) as { id: string };
  };
  const add = async (sort: string, kind: string, name: string, parent?: string) => (await post("/world/items", { sort, kind, name, parent })).id;
  const folder = mkdtempSync(join(tmpdir(), "infrarium-mixed-"));
  for (const x of ["shop-website", "back-office"]) cpSync(join(fixtures, x), join(folder, x), { recursive: true });
  await post("/projects", { path: join(folder, "shop-website"), directory: ".", varFile: "env/production.tfvars" });
  await post("/projects", { path: join(folder, "back-office"), directory: "." });
  const paris = await add("place", "site", "Paris office");
  const room = await add("place", "group", "Server room", paris);
  await add("thing", "storage", "File server", room);
  await add("thing", "gateway", "Firewall", paris);
  const host = await add("place", "host", "Rented servers");
  const vps = await add("thing", "compute", "Company website", host);
  await post("/world/items", { sort: "link", kind: "connects", name: "VPN", from: paris, to: vps });
  return folder;
}
