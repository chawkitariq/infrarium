// The one door to the computer. Its own questions are written in this app. `run` takes a command that Claude chose:
// it is called only for what run.ts knows to read, or after the button of the person. What a tool says about a failed reading is not repeated: it may name people or hold keys.
// About a failed change it is, cleaned: without it, nobody can find the cause.

export type Why = "missing" | "signin" | "denied" | "unreachable" | "time" | "gone" | "failed";
export class Trouble extends Error { constructor(readonly why: Why, /** What the tool itself said, once cleaned */ readonly said = "") { super(WORDS[why]); }
  get full() { return this.said ? `${this.message}: ${this.said}` : this.message; } }
/** The words of a tool about a failure, for the person and Claude, when something was to change. No key, no signed address, nothing long that could be one. */
export const words = (text: string) => clean(text.replace(/(https?:\/\/[^\s?"']+)\?[^\s"']+/g, "$1")).replace(/[A-Za-z0-9+/_=-]{40,}/g, (x) => (/^[a-z0-9-]+$/.test(x) || x.startsWith("arn") ? x : "[masqué]")).replace(/\s+/g, " ").trim().slice(0, 400);
const WORDS: Record<Why, string> = { missing: "the program was not found on this computer", signin: "the sign-in has ended or was refused", denied: "this sign-in may not read it", unreachable: "the provider could not be reached", time: "it did not answer in time", gone: "it does not exist any more", failed: "the program answered with an error" };

export interface Answer { out: string; err: string; ok: boolean; code?: number | null }
export type Program = "aws" | "cf" | "tofu";
export interface Pc {
  has(tool: Program): Promise<boolean>;
  /** The names of the profiles of AWS, and the region of each. Keys are never kept. */
  profiles(): Promise<Map<string, string>>;
  /** Starts a sign-in. It opens the browser of the person, who does the rest there. What the tool prints is dropped: it holds a link that opens the account. */
  login(tool: "aws" | "cf", key: string): Promise<boolean>;
  aws(args: string[], limit?: number): Promise<Answer>;
  cf(args: string[], account?: string): Promise<Answer>;
  /** Writes in the folder of Infrarium, in the person's home, and gives the full path. A file already there is never replaced. */
  save(path: string[], text: string): Promise<string>;
  add(path: string[], line: string): Promise<void>;
  /** The full path of a new file in that folder, for a tool that writes it itself. */
  place(path: string[]): Promise<string>;
  /** Only from the storage of AWS, for the code of a function. */
  download(url: string, to: string): Promise<void>;
  /** The code of an account, in the folder of Infrarium: read, written, taken away. Only there. */
  read(path: string[]): Promise<string | undefined>;
  write(path: string[], text: string): Promise<void>;
  erase(path: string[]): Promise<void>;
  list(path: string[]): Promise<string[]>;
  /** OpenTofu, in one of these folders, with one sign-in. */
  tofu(folder: string[], args: string[], key: string, limit: number): Promise<Answer>;
  /** Any program found on the computer, with its arguments one by one. Who calls it has judged it. */
  run(program: string, args: string[], limit: number): Promise<Answer>;
  /** Which of these programs are there. */
  found(programs: string[]): Promise<string[]>;
  /** The name of the account of GitHub that is signed in, if one is. */
  github(): Promise<string | undefined>;
  /** Starts the sign-in of GitHub. The person types the code that it gives on the page of GitHub. */
  githubLogin(code: (c: string) => void): Promise<boolean>;
  /** Opens a folder of Infrarium in the file explorer. */
  show(path: string[]): Promise<void>;
  /** Installs OpenTofu with the installer of Windows. Started by a button. */
  install(): Promise<boolean>;
  /** How many commands may run at once. */
  wide: number;
}

/** What each argument may be made of. On Windows cf is a script read by a shell: nothing here can mean something to it. */
export const SAFE = /^[\w.:/@+=,-]{1,400}$/;
/** The name of a sign-in, when it is one that the app may start. */
export const KEY = /^\w[\w-]{0,39}$/;
const PATH = /^(?:[A-Za-z]:\\|\/)[^"%^&|<>!;`$\r\n]*$/, LIMIT = 60_000, LONG = 300_000, MOST = 32 << 20;

/** Only headings and the region of each. Every other line is skipped. */
export function headings(text: string, config: boolean, into: Map<string, string>, central = new Set<string>()) {
  let now: string | undefined;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim(), head = /^\[([^\]]+)\]/.exec(line)?.[1]?.trim();
    if (line.startsWith("[")) {
      now = !head ? undefined : !config || head === "default" ? head : /^profile\s+(.+)$/.exec(head)?.[1]?.replace(/^["']|["']$/g, "");
      if (now && !into.has(now)) into.set(now, "");
    } else if (config && now) { const region = /^region\s*=\s*([\w-]+)$/.exec(line)?.[1]; if (region) into.set(now, region); if (/^sso_(session|start_url)\s*=/.test(line)) central.add(now); }
  }
}

export async function openPc(d: Desktop): Promise<Pc> {
  const run = d.childProcess!, fs = d.fs!, { platform, homedir, tmpdir, cpus } = await d.os!.info(), win = platform === "win32", cwd = tmpdir || homedir, found = new Map<string, Promise<string>>();
  const find = (tool: Program) => {
    let p = found.get(tool);
    if (!p) found.set(tool, (p = (async () => {
      const r = await run.exec(win ? `where ${tool}` : `command -v ${tool}`, { cwd, timeout: 15_000 }).catch(() => undefined);
      const list = (r?.stdout ?? "").split(/\r?\n/).map((x) => x.trim()).filter((x) => PATH.test(x) && (!win || (tool === "cf" ? /\.(cmd|exe)$/i : /\.exe$/i).test(x)));
      // Installed after the Claude app was opened: the system has not told it yet.
      if (win) list.push(...{ aws: ["C:\\Program Files\\Amazon\\AWSCLIV2\\aws.exe"], cf: [`${homedir}\\AppData\\Roaming\\npm\\cf.cmd`], tofu: [`${homedir}\\AppData\\Local\\Microsoft\\WinGet\\Links\\tofu.exe`, `${homedir}\\AppData\\Local\\Microsoft\\WinGet\\Packages\\OpenTofu.Tofu_Microsoft.Winget.Source_8wekyb3d8bbwe\\tofu.exe`] }[tool]);
      for (const x of list) if (PATH.test(x) && (await fs.exists(x).catch(() => false))) return x;
      found.delete(tool); // it may be installed later
      return "";
    })()));
    return p;
  };
  // A program that Claude names. It is looked for as the system does, never in a folder where anything may have been left.
  const other = async (tool: string) => {
    if (tool === "aws" || tool === "cf" || tool === "tofu") return find(tool);
    if (!/^[A-Za-z0-9][\w.-]{0,40}$/.test(tool)) throw new Trouble("failed");
    const r = await run.exec(win ? `where ${tool}` : `command -v ${tool}`, { cwd, timeout: 15_000 }).catch(() => undefined), list = (r?.stdout ?? "").split(/\r?\n/).map((x) => x.trim()).filter((x) => PATH.test(x) && !x.toLowerCase().startsWith(cwd.toLowerCase()) && (!win || /\.(exe|cmd|bat)$/i.test(x)));
    if (win) list.push(`${homedir}\\AppData\\Local\\Microsoft\\WinGet\\Links\\${tool}.exe`, ...(tool === "gh" ? ["C:\\Program Files\\GitHub CLI\\gh.exe"] : tool === "az" ? ["C:\\Program Files\\Microsoft SDKs\\Azure\\CLI2\\wbin\\az.cmd"] : tool === "git" ? ["C:\\Program Files\\Git\\cmd\\git.exe"] : []));
    // The .exe first: it receives each argument as it is.
    for (const x of list.sort((a, b) => Number(/\.exe$/i.test(b)) - Number(/\.exe$/i.test(a)))) if (PATH.test(x) && (await fs.exists(x).catch(() => false))) return x;
    return "";
  };
  /** Where gh keeps its sign-in, when it is not where it looks: the Claude app of Windows has folders of its own. */
  let ghHome: string | undefined;
  const launch = async (tool: string, args: string[], limit: number, home = tool === "gh" ? ghHome : undefined) => {
    const at = await other(tool);
    if (!at) throw new Trouble("missing");
    if (!(win && (/\.(cmd|bat)$/i.test(at) || home))) return start(at, args, limit);
    // Read by a shell of Windows: what it could understand is refused, never repaired.
    if (!args.every((a) => /^[^"%^&|<>!`\p{C}]*$/u.test(a) && !a.endsWith("\\"))) throw new Trouble("failed", `${tool} cannot be given these characters on Windows: " % ^ & | < > ! \``);
    return start(`${home ? `set "GH_CONFIG_DIR=${home}" & ` : ""}"${at}" ${args.map((a) => (SAFE.test(a) ? a : `"${a}"`)).join(" ")}`, [], limit, true);
  };
  const need = async (tool: Program) => { const at = await find(tool); if (!at) throw new Trouble("missing"); return at; };
  const sep = win ? "\\" : "/", start = async (at: string, args: string[], limit: number, shell = false, heard?: (c: string) => void) => new Promise<Answer>((done, fail) => {
    // No shell in between: each argument arrives as it is.
    const p = run.spawn(at, args, { cwd, ...(shell && { shell }) });
    let out = "", err = "";
    const late = setTimeout(() => { void p.kill().catch(() => undefined); fail(new Trouble("time")); }, limit);
    p.stdout.on("data", (c) => { if (out.length < MOST) out += c; });
    p.stderr.on("data", (c) => { heard?.(c); if (err.length < 1 << 16) err += c; });
    p.on("error", () => { clearTimeout(late); fail(new Trouble("failed")); });
    p.on("close", (code) => { clearTimeout(late); done({ out, err, ok: code === 0, code }); });
  });
  const place = async (path: string[]) => {
    if (!path.every((x) => /^[\p{L}\p{N}][\p{L}\p{N} ._-]{0,99}$/u.test(x) && !x.endsWith("."))) throw new Trouble("failed");
    const at = [homedir, "Infrarium", ...path];
    await fs.mkdir(at.slice(0, -1).join(sep), { recursive: true });
    return at.join(sep);
  };
  const inside = (path: string[]) => { if (path[0] !== "code" || path.length < 2) throw new Trouble("failed"); return place(path); };
  const fresh = async (path: string[]) => { const at = await place(path); if (await fs.exists(at)) throw new Trouble("failed"); return at; };
  return {
    place: fresh,
    save: async (path, text) => { const at = await fresh(path); await fs.writeFile(at, text, "utf8"); return at; },
    add: async (path, line) => fs.appendFile(await place(path), `${line}\n`, "utf8"),
    download: async (url, to) => {
      if (!/^https:\/\/[\w.-]+\.amazonaws\.com(\.cn)?\//.test(url)) throw new Trouble("failed");
      const a = await start(win ? "C:\\Windows\\System32\\curl.exe" : "curl", ["-sSf", ...(win ? ["--ssl-revoke-best-effort"] : []), "--max-time", "110", "-o", to, url], 120_000);
      if (!a.ok || !(await fs.exists(to))) throw new Trouble("failed", words(`the copy of the code was not received. ${a.err}`));
    },
    read: async (path) => { const at = await inside(path); return (await fs.exists(at)) ? fs.readFile(at, "utf8") : undefined; },
    write: async (path, text) => fs.writeFile(await inside(path), text, "utf8"),
    erase: async (path) => fs.rm(await inside(path), { force: true }),
    list: async (path) => { const at = await inside(path); return (await fs.exists(at)) ? (await fs.readdir(at)).map((e) => (e.isDirectory ? `${e.name}/` : e.name)) : []; },
    tofu: async (folder, args, key, limit) => {
      const at = await need("tofu"), dir = (await inside([...folder, "x"])).slice(0, -2);
      // Read by a shell, only because a key left in a variable must be taken away: each part is checked.
      if (!PATH.test(dir) || !/^[\p{L}\p{N}_][\p{L}\p{N} ._@-]{0,80}$/u.test(key) || !args.every((a) => SAFE.test(a))) throw new Trouble("failed");
      const off = ["AWS_ACCESS_KEY_ID", "AWS_SECRET_ACCESS_KEY", "AWS_SESSION_TOKEN", "AWS_REGION", "AWS_DEFAULT_REGION", "TF_CLI_ARGS", "TF_LOG", "TF_WORKSPACE", "TF_DATA_DIR"], on = { AWS_PROFILE: key, TF_IN_AUTOMATION: "1", CHECKPOINT_DISABLE: "1" };
      const line = win ? `${off.map((v) => `set "${v}=" & `).join("")}${Object.entries(on).map(([k, v]) => `set "${k}=${v}" & `).join("")}"${at}" "-chdir=${dir}" ${args.join(" ")}` : `env ${off.map((v) => `-u ${v}`).join(" ")} ${Object.entries(on).map(([k, v]) => `"${k}=${v}"`).join(" ")} "${at}" "-chdir=${dir}" ${args.join(" ")}`;
      return start(line, [], limit, true);
    },
    run: launch,
    found: async (programs) => (await Promise.all(programs.map(async (p) => ((await other(p).catch(() => "")) ? p : "")))).filter(Boolean),
    github: async () => {
      const who = async (home?: string) => { const a = await launch("gh", ["api", "user", "--jq", ".login"], 20_000, home).catch(() => undefined), n = a?.ok ? a.out.trim() : ""; return /^[\w-]{1,60}$/.test(n) ? n : undefined; };
      const usual = await who(ghHome);
      if (usual || !win || ghHome) return usual;
      const packs = `${homedir}\\AppData\\Local\\Packages`, list = [`${homedir}\\AppData\\Roaming\\GitHub CLI`, ...(await fs.readdir(packs).catch(() => [])).filter((e) => /^Claude_\w+$/.test(e.name)).map((e) => `${packs}\\${e.name}\\LocalCache\\Roaming\\GitHub CLI`)];
      for (const home of list) if (PATH.test(home) && (await fs.exists(`${home}\\hosts.yml`).catch(() => false))) { const n = await who(home); if (n) { ghHome = home; return n; } }
      return undefined;
    },
    githubLogin: async (code) => {
      const at = await other("gh"); if (!at) throw new Trouble("missing");
      let seen = "";
      return (await start(at, ["auth", "login", "--hostname", "github.com", "--git-protocol", "https", "--web", "--skip-ssh-key"], LONG * 2, false, (c) => { seen += c; const m = /\b[A-Z0-9]{4}-[A-Z0-9]{4}\b/.exec(seen); if (m) code(m[0]); })).ok;
    },
    show: async (path) => { const at = (await place([...path, "x"])).slice(0, -2); await d.shell?.openPath(at); },
    install: async () => { if (!win) return false; found.delete("tofu"); await start("winget install --exact --id=OpenTofu.Tofu --silent --accept-source-agreements --accept-package-agreements --disable-interactivity", [], 2 * LONG, true).catch(() => undefined); found.delete("tofu"); return !!(await find("tofu")); },
    wide: Math.min(Math.max(cpus || 4, 4), 12),
    has: async (tool) => !!(await find(tool)),
    profiles: async () => {
      const out = new Map<string, string>(), read = (name: string) => fs.readFile(`${homedir}${win ? "\\.aws\\" : "/.aws/"}${name}`, "utf8").catch(() => "");
      headings(await read("config"), true, out);
      headings(await read("credentials"), false, out);
      return new Map([...out].filter(([name]) => name && !name.startsWith("-")).sort(([a], [b]) => a.localeCompare(b)));
    },
    aws: async (args, limit = LIMIT) => start(await need("aws"), [...args, "--output", "json", "--no-cli-pager", "--no-cli-auto-prompt", "--cli-connect-timeout", "10", "--cli-read-timeout", "30"], limit),
    login: async (tool, key) => {
      if (!KEY.test(key)) throw new Trouble("failed");
      if (tool === "cf") {
        const line = `"${await need("cf")}" auth ${key === "default" ? "login --force" : `create ${key}`} --no-device`;
        return (await run.exec(win ? `set "CLOUDFLARE_API_TOKEN=" & ${line}` : `env -u CLOUDFLARE_API_TOKEN ${line}`, { cwd, timeout: LONG }).catch(() => ({ code: 1 }))).code === 0;
      }
      const text = await fs.readFile(`${homedir}${win ? "\\.aws\\" : "/.aws/"}config`, "utf8").catch(() => ""), known = new Map<string, string>(), central = new Set<string>();
      headings(text, true, known, central);
      return (await start(await need("aws"), [...(central.has(key) ? ["sso", "login"] : ["login"]), "--profile", key, ...(central.has(key) || known.get(key) ? [] : ["--region", "us-east-1"])], LONG)).ok;
    },
    cf: async (args, account = "") => {
      const at = await need("cf");
      if (![...args, ...(account ? [account] : [])].every((a) => SAFE.test(a))) throw new Trouble("failed");
      // A key in a variable would silently win over the sign-in that the person chose.
      const line = win ? `set "CLOUDFLARE_API_TOKEN=" & set "CLOUDFLARE_ACCOUNT_ID=${account}" & set "NO_COLOR=1" & set "CI=true" & "${at}" ${args.join(" ")}` : `env -u CLOUDFLARE_API_TOKEN CLOUDFLARE_ACCOUNT_ID=${account} NO_COLOR=1 CI=true "${at}" ${args.join(" ")}`;
      const r = await run.exec(line, { cwd, timeout: LIMIT }).catch(() => { throw new Trouble("failed"); });
      if (r.truncated) throw new Trouble("failed");
      if (r.code === null) throw new Trouble("time");
      return { out: r.stdout, err: r.stderr, ok: r.code === 0 };
    },
  };
}

const KEYS = /-----BEGIN[\s\S]*?(?:-----END[^-]*-----|$)|\b(?:AKIA|ASIA)[A-Z0-9]{12,}\b|\beyJ[\w-]{10,}\.[\w-]+\.?[\w-]*|\b(?:sk|pk|rk|ghp|gho|ghs|github_pat|glpat|xox[abps])[-_][\w-]{12,}|(?<=:\/\/)[^\s/@]+:[^\s/@]+(?=@)|(?<=(?:password|passwd|secret|token|api[-_]?key)\s*[=:]\s*)[^\s,;]+/gi;
/** A name chosen by a person can hold a key by mistake. It stops here, before the screen, the storage and Claude. */
export const clean = (s: string) => s.replace(KEYS, "[masqué]");
const scrub = (v: unknown): unknown => (typeof v === "string" ? clean(v) : Array.isArray(v) ? v.map(scrub) : v && typeof v === "object" ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, scrub(x)])) : v);
export function parse<T>(text: string): T { try { return scrub(JSON.parse(text.trim() || "null")) as T; } catch { throw new Trouble("failed"); } }

export const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
/** Runs what is given, so many at once. */
export function lanes(n: number) {
  let free = n; const queue: (() => void)[] = [];
  return async <T>(f: () => Promise<T>): Promise<T> => {
    if (free) free--; else await new Promise<void>((r) => queue.push(r));
    try { return await f(); } finally { const next = queue.shift(); if (next) next(); else free++; }
  };
}
