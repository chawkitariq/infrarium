// Puts the app, the engine and Electron in one folder that runs without installing.
// Not signed. Real installers come in Milestone 6.
import { cpSync, mkdirSync, mkdtempSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

if (process.platform === "darwin") throw new Error("The portable folder is made for Windows and Linux only.");
const root = join(import.meta.dirname, "..");
mkdirSync(join(root, "out", "portable"), { recursive: true });
const target = join(mkdtempSync(join(root, "out", "portable", "build-")), "Infrarium");
const app = join(target, "resources", "app");
const windows = process.platform === "win32";

cpSync(join(root, "node_modules", "electron", "dist"), target, { recursive: true, verbatimSymlinks: true });
rmSync(join(target, "resources", "default_app.asar"));
renameSync(join(target, windows ? "electron.exe" : "electron"), join(target, windows ? "Infrarium.exe" : "infrarium"));
for (const part of ["main", "renderer", "bin"]) cpSync(join(root, "out", part), join(app, "out", part), { recursive: true });
cpSync(join(root, "package.json"), join(app, "package.json"));
cpSync(join(root, "..", "fixtures", "shop-website"), join(target, "example", "shop-website"), { recursive: true });
if (windows) writeFileSync(join(target, "Performance test.cmd"), '@start "" "%~dp0Infrarium.exe" --perf\r\n');
console.log(target);
