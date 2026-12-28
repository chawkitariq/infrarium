// The first file of the app that runs without installing. It never changes place:
// a new version is put beside the current one, in "next", and takes its place the
// next time the app opens. The person opens the same thing every time.
const { existsSync, renameSync, rmSync } = require("node:fs");
const { join } = require("node:path");

// Gives true when the new version is in place. Whatever happens, one whole version stays.
function takeNext(dir) {
  const at = (name) => join(dir, name);
  if (!existsSync(at("out"))) renameSync(at("old"), at("out")); // stopped between the two moves below
  let taken = false;
  if (existsSync(at("next.ready"))) {
    try {
      rmSync(at("old"), { recursive: true, force: true });
      renameSync(at("out"), at("old")); // refused by Windows while a program uses it: next time, then
      try {
        renameSync(at("next"), at("out"));
        rmSync(at("next.ready"), { force: true });
        taken = true;
      } catch {
        renameSync(at("old"), at("out"));
      }
    } catch {}
  }
  for (const left of ["old", "parts"]) {
    try {
      rmSync(at(left), { recursive: true, force: true });
    } catch {}
  }
  return taken;
}
module.exports = { takeNext };

if (process.versions.electron && !process.env.VITEST) {
  const { app } = require("electron");
  if (process.env.INFRARIUM_USER_DATA) app.setPath("userData", process.env.INFRARIUM_USER_DATA);
  // Only the first window may do it. A second one hands over and closes.
  if (!app.commandLine.hasSwitch("perf") && app.requestSingleInstanceLock()) takeNext(__dirname);
  require("./out/main/main.cjs");
}
