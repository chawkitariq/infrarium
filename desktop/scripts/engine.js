// Builds the engine next to the app.
import { execFileSync } from "node:child_process";
import { join } from "node:path";

const root = join(import.meta.dirname, "..");
const name = process.platform === "win32" ? "infrarium.exe" : "infrarium";
execFileSync("go", ["build", "-trimpath", "-o", join(root, "out", "bin", name), "./cmd/infrarium"], {
  cwd: join(root, "..", "engine"),
  stdio: "inherit",
});
