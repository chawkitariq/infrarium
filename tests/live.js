// Runs a file of this folder outside the browser, with the same imports as the app.
import { createServer } from "vite";
const s = await createServer({ configFile: false, server: { middlewareMode: true, hmr: false, ws: false }, appType: "custom", logLevel: "error", optimizeDeps: { noDiscovery: true } });
try { await s.ssrLoadModule(`/${process.argv[2]}`); } catch (e) { console.error(e); process.exitCode = 1; } finally { await s.close(); process.exit(); }
