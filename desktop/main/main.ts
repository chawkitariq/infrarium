import { app, BrowserWindow, dialog, ipcMain, Menu, protocol, session, shell, type IpcMainInvokeEvent } from "electron";
import { readFile, writeFile } from "node:fs/promises";
import { extname, join, normalize, sep } from "node:path";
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

const refuse = (status: number, message: string) => Response.json({ code: "app", message }, { status });

const ID = "prj_[0-9a-f]{16}";
// Everything the page may ask for. Trusting a project is not here: see "trust".
const ROUTES = ["GET /status", "GET /discover", "POST /detect", "GET /projects", "POST /projects",
  `GET /projects/${ID}/scene`, `POST /projects/${ID}/refresh`, `POST /projects/${ID}/compare`,
  // These change what Infrarium shows, and nothing real.
  "GET /world", `DELETE /projects/${ID}`].map((r) => new RegExp(`^${r}$`));

const ask = (method: string, path: string, body?: string) => fetch(`${engine!.url}/v1${path}`, {
  method,
  headers: { Authorization: `Bearer ${engine!.token}`, Origin: ORIGIN, "Content-Type": "application/json" },
  body: body || undefined,
  redirect: "error",
});

async function api(request: Request, url: URL): Promise<Response> {
  const path = url.pathname.slice("/api/v1".length);
  if (url.search || !url.pathname.startsWith("/api/v1/") || !ROUTES.some((r) => r.test(`${request.method} ${path}`))) return refuse(404, "Unknown request.");
  if (!engine) return refuse(503, "The engine is not running.");
  try {
    const answer = await ask(request.method, path, request.method === "GET" ? undefined : await request.text());
    return new Response(answer.body, { status: answer.status, headers: { "Content-Type": "application/json" } });
  } catch {
    return refuse(503, "The engine does not answer.");
  }
}

/** Asked by the system, not by the page, so the page cannot answer for the person. */
async function trust(id: unknown, chosen: unknown): Promise<string | undefined> {
  const connections = Array.isArray(chosen) ? chosen.map((c: Partial<Record<string, unknown>> | null) => ({ provider: c?.provider, name: c?.name })) : undefined;
  if (!engine || typeof id !== "string" || !new RegExp(`^${ID}$`).test(id) || !connections?.every((c) => typeof c.provider === "string" && typeof c.name === "string")) return "Unknown project.";
  const projects = (await (await ask("GET", "/projects")).json()) as { id: string; name: string; environment: string; path: string }[];
  const project = projects.find((p) => p.id === id);
  if (!project) return "Unknown project.";
  const { response } = await dialog.showMessageBox(window!, {
    type: "warning",
    message: `Trust ${project.name} / ${project.environment}?`,
    detail: `${project.path}\n\nComparing runs OpenTofu or Terraform with this project's code, on this computer, with ${connections.length ? connections.map((c) => `the connection "${c.name}" (${c.provider})`).join(" and ") : "the sign-ins the project chooses"}. Continue only if you know where the code comes from.\n\nInfrarium only asks for a plan and applies nothing. You are asked again when the providers, modules or programs that the code runs change, but not when a script it calls changes.`,
    buttons: ["Cancel", "Trust this project"],
    defaultId: 0,
    cancelId: 0,
    noLink: true,
  });
  if (response !== 1) return "The project was not trusted.";
  const answer = await ask("POST", `/projects/${id}/trust`, JSON.stringify({ connections }));
  return answer.ok ? undefined : ((await answer.json()) as { message: string }).message;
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

const ours = (e: IpcMainInvokeEvent) => e.senderFrame?.origin === ORIGIN && e.senderFrame.parent === null;

function open() {
  window = new BrowserWindow({
    width: 1360, height: 880, minWidth: 720, minHeight: 520, show: false, backgroundColor: "#ffffff",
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
    session.defaultSession.setPermissionRequestHandler((_w, _p, answer) => answer(false));
    session.defaultSession.setPermissionCheckHandler(() => false);
    protocol.handle("app", (request) => {
      const url = new URL(request.url);
      if (url.host !== "infrarium") return new Response(null, { status: 404 });
      return url.pathname.startsWith("/api/") ? api(request, url) : page(url);
    });
    ipcMain.handle("pick-folder", async (e) => {
      if (!ours(e)) return undefined;
      const { filePaths } = await dialog.showOpenDialog(window!, { properties: ["openDirectory"] });
      return filePaths[0];
    });
    ipcMain.handle("trust", (e, id, profile) => (ours(e) ? trust(id, profile) : "Unknown project."));
    if (process.platform !== "darwin") Menu.setApplicationMenu(null);
    if (perf) await runPerf();
    else {
      try {
        engine = await startEngine(binary, join(app.getPath("userData"), "engine"));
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
  app.on("quit", () => engine?.stop());
}
