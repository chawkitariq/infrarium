// Puts the app, the engine and Electron in one folder that runs without installing:
//   node scripts/portable.js [windows]
// Not signed. Real installers come in Milestone 7.
import { execFileSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const root = join(import.meta.dirname, "..");
const windows = process.platform === "win32" || process.argv[2] === "windows";
if (process.platform === "darwin" && !windows) throw new Error("There is no portable folder for macOS yet.");
const run = (...args) => execFileSync(process.execPath, args, { cwd: root, stdio: "inherit" });

let electron = join(root, "node_modules", "electron");
if (windows && process.platform !== "win32") {
  // Electron's own installer, on a copy of its package. It checks the checksum.
  electron = join(root, "node_modules", ".electron-windows", "electron");
  const { version } = JSON.parse(readFileSync(join(root, "node_modules", "electron", "package.json"), "utf8"));
  const ready = join(electron, "dist", "version");
  if (!existsSync(ready) || readFileSync(ready, "utf8").replace(/^v/, "").trim() !== version) {
    rmSync(electron, { recursive: true, force: true });
    cpSync(join(root, "node_modules", "electron"), electron, { recursive: true, filter: (p) => !/electron[\\/](dist|path\.txt)/.test(p.slice(root.length + "/node_modules/".length)) });
    execFileSync(process.execPath, [join(electron, "install.js")], { stdio: "inherit", env: { ...process.env, ELECTRON_INSTALL_PLATFORM: "win32", ELECTRON_INSTALL_ARCH: "x64" } });
  }
}

mkdirSync(join(root, "out", "portable"), { recursive: true });
const target = join(mkdtempSync(join(root, "out", "portable", "build-")), "Infrarium");
const app = join(target, "resources", "app");
cpSync(join(electron, "dist"), target, { recursive: true, verbatimSymlinks: true });
rmSync(join(target, "resources", "default_app.asar"));
renameSync(join(target, windows ? "electron.exe" : "electron"), join(target, windows ? "Infrarium.exe" : "infrarium"));
run("scripts/engine.js", windows ? "windows" : "");
const engine = windows ? "infrarium.exe" : "infrarium";
for (const part of ["main", "renderer", join("bin", engine)]) cpSync(join(root, "out", part), join(app, "out", part), { recursive: true });
cpSync(join(root, "scripts", "start.cjs"), join(app, "start.cjs"));
writeFileSync(join(app, "package.json"), JSON.stringify({ ...JSON.parse(readFileSync(join(root, "package.json"), "utf8")), main: "start.cjs" }, null, 2));
for (const f of ["shop-website", "built-in"]) cpSync(join(root, "..", "fixtures", f), join(target, "examples", f), { recursive: true });
if (windows) writeFileSync(join(target, "Performance test.cmd"), '@start "" "%~dp0Infrarium.exe" --perf\r\n');
console.log(target);
