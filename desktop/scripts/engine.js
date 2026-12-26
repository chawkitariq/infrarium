// Builds the engine next to the app.
import { execFileSync } from "node:child_process";
import { join } from "node:path";

const root = join(import.meta.dirname, "..");
// "windows" makes the Windows engine on any system.
const windows = process.platform === "win32" || process.argv[2] === "windows";
const name = windows ? "infrarium.exe" : "infrarium";
execFileSync("go", ["build", "-trimpath", "-o", join(root, "out", "bin", name), "./cmd/infrarium"], {
  cwd: join(root, "..", "engine"),
  stdio: "inherit",
  env: { ...process.env, CGO_ENABLED: "0", ...(windows && { GOOS: "windows", GOARCH: "amd64" }) },
});
