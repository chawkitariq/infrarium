declare module "*.md?raw" { const text: string; export default text; }

interface SampleTool { name: string; description: string; inputSchema?: object; execute(input: Record<string, unknown>, context?: { signal: AbortSignal }): unknown }
interface SampleOptions { onText?: (u: { text: string; delta: string }) => void; signal?: AbortSignal; tools?: SampleTool[]; modelTier?: "default" | "complex" | "quick"; cache?: false }
type Sample = (input: { role: "user" | "assistant"; content: string }[], o?: SampleOptions) => Promise<{ text: string; truncated: boolean; modelTierApplied?: string }>;
type Allowed = "granted" | "prompt" | "denied" | "unavailable";
interface Child {
  stdout: { on(event: "data", f: (chunk: string) => void): void }; stderr: { on(event: "data", f: (chunk: string) => void): void };
  on(event: "close", f: (code: number | null) => void): void; on(event: "error", f: (e: Error) => void): void; kill(): Promise<unknown>;
}
interface Desktop {
  install?: { state(): Promise<"available" | "installed" | "unavailable">; request(): Promise<string>; open?(): Promise<string> };
  window?: { setOptions(o: { width: number; height: number; minWidth: number; minHeight: number }): Promise<unknown> };
  app?: { dock: { setIcon(png: string): Promise<unknown> } };
  permissions?: { state(name: "full-access"): Promise<Allowed>; request(names: "full-access"[]): Promise<Record<string, Allowed>>; manage(): Promise<void> };
  childProcess?: { exec(command: string, o?: { cwd?: string; timeout?: number }): Promise<{ stdout: string; stderr: string; code: number | null; truncated: boolean }>; spawn(command: string, args: string[], o?: { cwd?: string; shell?: boolean }): Child };
  fs?: { readdir(path: string): Promise<{ name: string; isFile: boolean; isDirectory: boolean }[]>; rm(path: string, o?: { force?: boolean }): Promise<void>; readFile(path: string, encoding: "utf8"): Promise<string>; exists(path: string): Promise<boolean>; mkdir(path: string, o: { recursive: true }): Promise<void>; writeFile(path: string, data: string, encoding: "utf8"): Promise<void>; appendFile(path: string, data: string, encoding: "utf8"): Promise<void> };
  shell?: { openPath(path: string): Promise<void> };
  os?: { info(): Promise<{ platform: string; homedir: string; tmpdir: string; cpus: number }> };
}
interface Window { claude?: { use(name: "sample"): Promise<Sample | null>; use(name: "desktop"): Promise<Desktop | null> } }
