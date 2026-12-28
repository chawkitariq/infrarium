import { app, BrowserWindow, dialog, ipcMain, Menu, nativeTheme, protocol, session, shell, type IpcMainInvokeEvent } from "electron";
import { readFile, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { request } from "node:http";
import { extname, join, normalize, sep } from "node:path";
import { Readable } from "node:stream";
import { Agents, Agreed, type Refusal } from "./ai";
import { BUTTONS, LOOK } from "./look";
import { follow, ORIGIN, startEngine, type Engine } from "./engine";

const out = join(import.meta.dirname, "..");
const pages = join(out, "renderer");
const perf = app.commandLine.hasSwitch("perf");
const binary = join(out, "bin", process.platform === "win32" ? "infrarium.exe" : "infrarium");

const TYPES: Record<string, string> = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".woff2": "font/woff2" };
const CSP = "default-src 'none'; script-src 'self'; style-src 'self'; font-src 'self'; img-src 'self' data: blob:; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";

if (process.env.INFRARIUM_USER_DATA) app.setPath("userData", process.env.INFRARIUM_USER_DATA);
// Chromium would otherwise fetch optional parts of itself. This app contacts nobody on its own.
for (const s of ["disable-component-update", "disable-background-networking"]) app.commandLine.appendSwitch(s);
protocol.registerSchemesAsPrivileged([{ scheme: "app", privileges: { standard: true, secure: true, supportFetchAPI: true } }]);

let engine: Engine | undefined;
let window: BrowserWindow | undefined;
let agents: Agents | undefined;

const refuse = (status: number, message: string) => Response.json({ code: "app", message }, { status });

const ID = "prj_[0-9a-f]{16}", ITEM = "(plc|thg|lnk)_[0-9a-f]{16}", THING = "[\\w%:.~!'()*-]{1,900}"; // any thing, encoded, so never a slash
// Everything the page may ask for. Trusting a project and connecting to a server are not here: see below.
const ROUTES = ["GET /status", "GET /discover", "(GET|POST) /accounts", "POST /detect", "GET /projects", "POST /projects",
  `GET /projects/${ID}/scene`, `POST /projects/${ID}/refresh`, `(GET|POST) /projects/${ID}/code`, `POST /projects/${ID}/keep-code`, `POST /projects/${ID}/forget-key`, `POST /projects/${ID}/compare`,
  // These change what Infrarium shows, and nothing real.
  "GET /world", `DELETE /projects/${ID}`, `PUT /projects/${ID}/place`, "POST /world/items", `(PATCH|DELETE) /world/items/${ITEM}`, `POST /world/items/${ITEM}/confirm`,
  // An agent only reads. What it was given can be taken back at any time.
  "GET /activity", "GET /shown", "GET /requests", "POST /requests/req_[0-9a-f]{16}/answer", "(GET|POST) /agents", "(PATCH|DELETE) /agents/agt_[0-9a-f]{16}", "POST /agents/agt_[0-9a-f]{16}/key", "(GET|PUT) /ai",
  // A proposal is only drawn. A price is a number the person knows.
  "(GET|POST) /changes", "(GET|DELETE) /changes/(chg|prj)_[0-9a-f]{16}", "GET /costs", `(PUT|DELETE) /costs/${THING}`, "GET /checks",
  "PUT /view", "GET /work", "POST /activity/[0-9]{1,15}/undo"].map((r) => new RegExp(`^${r}$`));

/** Not fetch, which gives up after five minutes: reading a large account can take longer. */
const ask = (method: string, path: string, body?: string) => new Promise<Response>((done, failed) => {
  const r = request(`${engine!.url}/v1${path}`, { method, headers: { Authorization: `Bearer ${engine!.token}`, Origin: ORIGIN, "Content-Type": "application/json", "Content-Length": Buffer.byteLength(body ?? "") } },
    (a) => done(new Response(a.statusCode === 204 ? null : (Readable.toWeb(a) as ReadableStream), { status: a.statusCode })));
  r.on("error", failed);
  r.end(body);
});

async function api(request: Request, url: URL): Promise<Response> {
  const path = url.pathname.slice("/api/v1".length);
  // Only the list of what was done takes anything after its name.
  const only = path === "/activity" && request.method === "GET" ? new URLSearchParams([...url.searchParams].filter(([k]) => k === "target" || k === "limit")).toString() : "";
  if ((url.search && !only) || !url.pathname.startsWith("/api/v1/") || !ROUTES.some((r) => r.test(`${request.method} ${path}`))) return refuse(404, "Unknown request.");
  if (!engine) return refuse(503, "The engine is not running.");
  try {
    const gone = request.method === "DELETE" ? /^\/agents\/(.+)$/.exec(path)?.[1] : undefined;
    const kept = gone && (await builtIn(gone))?.key === "system";
    const answer = await ask(request.method, only ? `${path}?${only}` : path, request.method === "GET" ? undefined : await request.text());
    if (gone && answer.ok) {
      agents?.end(gone);
      if (kept && (await agents?.forgetKey(gone))) return Response.json({ code: "key_left", message: "The access is taken back, but the key of its AI is still in the system's store, under Infrarium AI key." }, { status: 500 });
    }
    return new Response(answer.body, { status: answer.status, headers: { "Content-Type": "application/json" } });
  } catch {
    return refuse(503, "The engine does not answer.");
  }
}

/** Asked by the system, not by the page, so the page cannot answer for the person. */
async function trust(id: unknown, chosen: unknown, lang: unknown): Promise<string | undefined> {
  const connections = Array.isArray(chosen) ? chosen.map((c: Partial<Record<string, unknown>> | null) => ({ provider: c?.provider, name: c?.name })) : undefined;
  if (!engine || typeof id !== "string" || !new RegExp(`^${ID}$`).test(id) || !connections?.every((c) => typeof c.provider === "string" && typeof c.name === "string")) return "Unknown project.";
  const fr = lang === "fr";
  const projects = (await (await ask("GET", "/projects")).json()) as { id: string; name: string; environment: string; path: string }[];
  const project = projects.find((p) => p.id === id);
  if (!project) return "Unknown project.";
  const { response } = await dialog.showMessageBox(window!, {
    type: "warning",
    message: fr ? `Faire confiance à ${project.name} / ${project.environment} ?` : `Trust ${project.name} / ${project.environment}?`,
    detail: fr
      ? `${project.path}\n\nComparer lance OpenTofu ou Terraform avec le code de ce projet, sur cet ordinateur, avec ${connections.length ? connections.map((c) => `la connexion « ${c.name} » (${c.provider})`).join(" et ") : "les connexions que le projet choisit"}. Continue seulement si tu sais d’où vient ce code.\n\nInfrarium demande seulement un plan et n’applique rien. La question revient quand les connecteurs, modules ou programmes lancés par le code changent, mais pas quand un script qu’il appelle change.`
      : `${project.path}\n\nComparing runs OpenTofu or Terraform with this project's code, on this computer, with ${connections.length ? connections.map((c) => `the connection "${c.name}" (${c.provider})`).join(" and ") : "the sign-ins the project chooses"}. Continue only if you know where the code comes from.\n\nInfrarium only asks for a plan and applies nothing. You are asked again when the providers, modules or programs that the code runs change, but not when a script it calls changes.`,
    buttons: fr ? ["Annuler", "Faire confiance à ce projet"] : ["Cancel", "Trust this project"],
    defaultId: 0,
    cancelId: 0,
    noLink: true,
  });
  if (response !== 1) return fr ? "Le projet n’a pas reçu ta confiance." : "The project was not trusted.";
  const answer = await ask("POST", `/projects/${id}/trust`, JSON.stringify({ connections }));
  return answer.ok ? undefined : ((await answer.json()) as { message: string }).message;
}

const AGENT = /^agt_[0-9a-f]{16}$/;
const builtIn = async (id: string) => ((await (await ask("GET", "/agents")).json()) as { id: string; ai?: { address: string; key: string } }[]).find((a) => a.id === id)?.ai;

/** Before anything leaves for an address, the system asks the person, once for each address. */
async function mayReach(address: string, lang: unknown, variable = ""): Promise<Refusal | undefined> {
  const agreed = new Agreed(join(app.getPath("userData"), "ai-addresses.json"));
  const agreement = variable ? `${address} ${variable}` : address; // each variable is agreed on its own
  if (await agreed.has(agreement)) return undefined;
  let host: string;
  try {
    host = new URL(address).host;
  } catch {
    return { code: "invalid_address", message: "This address is not valid." };
  }
  const fr = lang === "fr";
  const { response } = await dialog.showMessageBox(window!, {
    type: "question",
    message: fr ? `Utiliser l’IA de ${host} ?` : `Use the AI at ${host}?`,
    detail: fr
      ? `${address}\n\nQuand tu poses une question à cet agent, voici ce qui part à cette adresse : ta question, et ce que l’agent lit pour répondre, comme les noms, les réglages et les chemins de dossiers de ton infrastructure. ${variable ? `Le contenu de la variable ${variable}` : "Ta clé d’IA"} y part aussi, pour ouvrir l’accès.\n\nLes conditions et les prix sont ceux de ce fournisseur. Tes mots de passe et les clés de tes serveurs ou de tes clouds ne sont jamais lus.`
      : `${address}\n\nWhen you ask this agent something, this goes to that address: your question, and what the agent reads to answer, such as names, settings and folder paths of your infrastructure. ${variable ? `What the variable ${variable} holds` : "Your AI key"} goes there too, to open the access.\n\nThe terms and prices are those of that provider. Your passwords and the keys of your servers or clouds are never read.`,
    buttons: fr ? ["Annuler", "Utiliser cette IA"] : ["Cancel", "Use this AI"],
    defaultId: 0,
    cancelId: 0,
    noLink: true,
  });
  if (response !== 1) return { code: "cancelled", message: "" };
  await agreed.add(agreement);
  return undefined;
}

const text = (x: unknown): x is string => typeof x === "string" && x.length <= 8000;

async function aiModels(format: unknown, address: unknown, key: unknown, variable: unknown, lang: unknown): Promise<{ models?: string[]; refusal?: Refusal }> {
  if (!agents || !text(format) || !text(address) || !text(key) || !text(variable) || !/^(messages|responses|chat)$/.test(format) || !/^https?:/.test(address)) return { refusal: { code: "invalid_address", message: "This address is not valid." } };
  if (variable && !/^[A-Za-z_]\w{0,99}$/.test(variable)) return { refusal: { code: "invalid_key", message: "That is not the name of a variable." } };
  const refusal = await mayReach(address, lang, variable);
  if (refusal) return { refusal };
  // The page only gives the name: what the variable holds never reaches it.
  const secret = variable ? process.env[variable]?.trim() : key;
  return variable && !secret ? { refusal: { code: "no_variable", message: `The environment variable ${variable} is empty, or did not exist when Infrarium started.` } } : agents.models(format, address, secret ?? "");
}

/** The models that the AI of one agent offers. */
async function aiModelsOf(id: unknown, lang: unknown): Promise<{ models?: string[]; refusal?: Refusal }> {
  const ai = agents && text(id) && AGENT.test(id) ? await builtIn(id) : undefined;
  if (!ai) return { refusal: { code: "no_agent", message: "Unknown agent." } };
  const refusal = await mayReach(ai.address, lang, /^env:(.+)$/.exec(ai.key)?.[1]);
  return refusal ? { refusal } : agents!.modelsOf(id as string);
}

async function aiAsk(id: unknown, question: unknown, where: unknown, lang: unknown): Promise<Refusal | undefined> {
  if (!agents || !text(id) || !text(question) || !text(where) || !AGENT.test(id)) return { code: "no_agent", message: "Unknown agent." };
  const ai = await builtIn(id);
  if (!ai) return { code: "no_agent", message: "Unknown agent." };
  const refusal = await mayReach(ai.address, lang, /^env:(.+)$/.exec(ai.key)?.[1]);
  if (!refusal) agents.ask(id, question, where);
  return refusal;
}

/** The first connection to a server is also asked by the system. */
async function askServer(id: unknown, lang: unknown): Promise<Refusal | undefined> {
  if (!engine || typeof id !== "string" || !new RegExp(`^${ITEM}$`).test(id)) return { code: "app", message: "Unknown server." };
  const { things } = (await (await ask("GET", "/world")).json()) as { things: { id: string; name: string; host?: string; askedAt?: string }[] };
  const server = things.find((t) => t.id === id);
  if (!server?.host) return { code: "app", message: "Unknown server." };
  const fr = lang === "fr";
  if (!server.askedAt) {
    const { response } = await dialog.showMessageBox(window!, {
      type: "question",
      message: fr ? `Se connecter à « ${server.host} » ?` : `Connect to "${server.host}"?`,
      detail: fr
        ? "Infrarium utilise ton programme ssh et tes clés, sans les lire. Ta configuration SSH s’applique, y compris un intermédiaire qu’elle lancerait.\n\nUne seule commande de lecture est envoyée : système, processeurs, mémoire, disque et durée de fonctionnement. Rien n’est modifié sur le serveur."
        : "Infrarium uses your ssh program and your keys, without reading them. Your SSH configuration applies, including any proxy program it starts.\n\nOne command that only reads is sent: system, processors, memory, disk and running time. Nothing is changed on the server.",
      buttons: fr ? ["Annuler", "Se connecter"] : ["Cancel", "Connect"],
      defaultId: 0,
      cancelId: 0,
      noLink: true,
    });
    if (response !== 1) return { code: "cancelled", message: "" };
  }
  const answer = await ask("POST", `/world/items/${id}/ask`);
  return answer.ok ? undefined : ((await answer.json()) as { code: string; message: string });
}

async function page(url: URL): Promise<Response> {
  const file = normalize(join(pages, decodeURIComponent(url.pathname)));
  const type = TYPES[extname(file)];
  if (!file.startsWith(pages + sep) || !type) return new Response(null, { status: 404 });
  try {
    return new Response(new Uint8Array(await readFile(file)), {
      headers: { "Content-Type": type, "Content-Security-Policy": CSP, "X-Content-Type-Options": "nosniff" },
    });
  } catch {
    return new Response(null, { status: 404 });
  }
}

/** A new version was put beside this one. scripts/start.cjs takes it at the next start. */
const nextVersion = () => existsSync(join(app.getAppPath(), "next.ready"));
async function restart() {
  if (!nextVersion()) return;
  await agents?.endAll();
  await engine?.stop(); // Windows moves no program that still runs
  app.relaunch();
  app.quit();
}

const ours = (e: IpcMainInvokeEvent) => e.senderFrame?.origin === ORIGIN && e.senderFrame.parent === null;

function open() {
  const look = LOOK[nativeTheme.shouldUseDarkColors ? "dark" : "light"];
  window = new BrowserWindow({
    width: 1360, height: 880, minWidth: 720, minHeight: 520, show: false, backgroundColor: look.color,
    // The interface goes up to the edge. macOS keeps its own bar, which was not tried without.
    ...(process.platform === "darwin" || perf ? {} : { titleBarStyle: "hidden" as const, titleBarOverlay: { ...look, height: BUTTONS } }),
    webPreferences: { preload: join(out, "main", "preload.cjs"), sandbox: true, contextIsolation: true, nodeIntegration: false, webviewTag: false, spellcheck: false },
  });
  window.once("ready-to-show", () => window?.show());
  void window.loadURL(`${ORIGIN}/${perf ? "perf" : "index"}.html${app.commandLine.hasSwitch("short") ? "?short" : ""}`);
}

app.on("web-contents-created", (_, contents) => {
  contents.on("will-navigate", (e) => e.preventDefault());
  contents.on("will-attach-webview", (e) => e.preventDefault());
  contents.setWindowOpenHandler(() => ({ action: "deny" }));
});

async function runPerf() {
  ipcMain.handle("perf-memory", (e) => (ours(e) ? app.getAppMetrics().reduce((sum, p) => sum + p.memory.workingSetSize, 0) / 1024 : 0));
  ipcMain.handle("perf-report", async (e, report: object) => {
    if (!ours(e)) return;
    const gpu = (await app.getGPUInfo("basic")) as { gpuDevice?: unknown };
    const { cpus, totalmem, release } = await import("node:os");
    const full = {
      date: new Date().toISOString(), system: `${process.platform} ${release()} ${process.arch}`, cpu: cpus()[0]?.model, cores: cpus().length,
      memoryGB: Math.round(totalmem() / 2 ** 30), electron: process.versions.electron, acceleration: app.getGPUFeatureStatus().webgl, gpu: gpu.gpuDevice, ...report,
    };
    const file = join(process.env.INFRARIUM_PERF_DIR ?? app.getPath("desktop"), `infrarium-perf-${Date.now()}.json`);
    await writeFile(file, JSON.stringify(full, null, 2));
    console.log(JSON.stringify(full, null, 2));
    if (process.env.INFRARIUM_PERF_DIR) app.quit();
    else shell.showItemInFolder(file);
    return file;
  });
}

if (!perf && !app.requestSingleInstanceLock()) app.quit();
else {
  app.on("second-instance", () => {
    if (window?.isMinimized()) window.restore();
    window?.focus();
  });
  void app.whenReady().then(async () => {
    session.defaultSession.setSpellCheckerDictionaryDownloadURL(`${ORIGIN}/none/`); // it would download a dictionary
    // Only writing text to the clipboard, which needs a click. Never reading it.
    const allowed = "clipboard-sanitized-write";
    session.defaultSession.setPermissionRequestHandler((_w, p, answer) => answer(p === allowed));
    session.defaultSession.setPermissionCheckHandler((_w, p) => p === allowed);
    protocol.handle("app", (request) => {
      const url = new URL(request.url);
      if (url.host !== "infrarium") return new Response(null, { status: 404 });
      return url.pathname.startsWith("/api/") ? api(request, url) : page(url);
    });
    ipcMain.handle("look", (e, theme) => {
      if (ours(e) && (theme === "light" || theme === "dark") && process.platform !== "darwin") window?.setTitleBarOverlay({ ...LOOK[theme as keyof typeof LOOK], height: BUTTONS });
    });
    ipcMain.handle("next-version", (e) => ours(e) && nextVersion());
    ipcMain.handle("restart", (e) => (ours(e) ? restart() : undefined));
    ipcMain.handle("pick-folder", async (e) => {
      if (!ours(e)) return undefined;
      const { filePaths } = await dialog.showOpenDialog(window!, { properties: ["openDirectory", "createDirectory"] });
      return filePaths[0];
    });
    ipcMain.handle("trust", (e, id, connections, lang) => (ours(e) ? trust(id, connections, lang) : "Unknown project."));
    ipcMain.handle("ask", (e, id, lang) => (ours(e) ? askServer(id, lang) : { code: "app", message: "Unknown server." }));
    ipcMain.handle("ai-models", (e, format, address, key, variable, lang) => (ours(e) ? aiModels(format, address, key, variable, lang) : {}));
    ipcMain.handle("ai-models-of", (e, id, lang) => (ours(e) ? aiModelsOf(id, lang) : {}));
    ipcMain.handle("ai-key", (e, id, key) => (ours(e) && agents && text(id) && text(key) && AGENT.test(id) ? agents.saveKey(id, key) : { code: "no_agent", message: "Unknown agent." }));
    ipcMain.handle("ai-ask", (e, id, text, where, lang) => (ours(e) ? aiAsk(id, text, where, lang) : { code: "no_agent", message: "Unknown agent." }));
    ipcMain.handle("ai-reset", (e, id) => (ours(e) && text(id) ? agents?.reset(id) : undefined));
    ipcMain.handle("ai-stop", (e, id) => (ours(e) && text(id) ? agents?.stop(id) : undefined));
    if (process.platform !== "darwin") Menu.setApplicationMenu(null);
    if (perf) await runPerf();
    else {
      try {
        const dir = join(app.getPath("userData"), "engine");
        engine = await startEngine(binary, dir);
        agents = new Agents(binary, dir, (agent, event) => window?.webContents.send("agent", agent, event));
        follow(engine, (event) => window?.webContents.send("event", event));
      } catch (e) {
        dialog.showErrorBox("Infrarium could not start its engine", e instanceof Error ? e.message : String(e));
        app.quit();
        return;
      }
    }
    open();
  });
  app.on("window-all-closed", () => app.quit());
  app.on("quit", () => {
    void agents?.endAll();
    void engine?.stop();
  });
}
