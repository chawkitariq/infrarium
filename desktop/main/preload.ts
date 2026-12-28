import { contextBridge, ipcRenderer } from "electron";
import type { AgentEvent, Refusal } from "./ai";

// The whole bridge. The interface gets no token, no Node and no file access.
const bridge = {
  /** The window's own buttons follow the theme. */
  look: (theme: "light" | "dark"): Promise<void> => ipcRenderer.invoke("look", theme),
  /** Whether a new version waits beside this one, and the restart that takes it. */
  nextVersion: (): Promise<boolean> => ipcRenderer.invoke("next-version"),
  restart: (): Promise<void> => ipcRenderer.invoke("restart"),
  pickFolder: (): Promise<string | undefined> => ipcRenderer.invoke("pick-folder"),
  /** Opens the system's own question. Answers with the reason when the project is not trusted. */
  trust: (project: string, connections: { provider: string; name: string }[], lang: string): Promise<string | undefined> => ipcRenderer.invoke("trust", project, connections, lang),
  /** Connects to a server the person declared. The system asks before the first time. */
  ask: (item: string, lang: string): Promise<Refusal | undefined> => ipcRenderer.invoke("ask", item, lang),
  /** What an AI address offers. The system asks before anything goes there for the first time. */
  aiModels: (format: string, address: string, key: string, variable: string, lang: string): Promise<{ models?: string[]; refusal?: Refusal }> => ipcRenderer.invoke("ai-models", format, address, key, variable, lang),
  aiModelsOf: (agent: string, lang: string): Promise<{ models?: string[]; refusal?: Refusal }> => ipcRenderer.invoke("ai-models-of", agent, lang),
  /** The key goes to the system's store. The page can never read it back. */
  aiKey: (agent: string, key: string): Promise<Refusal | undefined> => ipcRenderer.invoke("ai-key", agent, key),
  aiAsk: (agent: string, text: string, where: string, lang: string): Promise<Refusal | undefined> => ipcRenderer.invoke("ai-ask", agent, text, where, lang),
  aiStop: (agent: string): Promise<void> => ipcRenderer.invoke("ai-stop", agent),
  /** Starts a new conversation. */
  aiReset: (agent: string): Promise<void> => ipcRenderer.invoke("ai-reset", agent),
  onAgent: (f: (agent: string, event: AgentEvent) => void) => {
    const listen = (_: unknown, agent: string, event: AgentEvent) => f(agent, event);
    ipcRenderer.on("agent", listen);
    return () => void ipcRenderer.off("agent", listen);
  },
  onEvent: (f: (event: unknown) => void) => {
    const listen = (_: unknown, event: unknown) => f(event);
    ipcRenderer.on("event", listen);
    return () => void ipcRenderer.off("event", listen);
  },
};
export type Bridge = typeof bridge;

const perf = {
  perfMemory: (): Promise<number> => ipcRenderer.invoke("perf-memory"),
  perfReport: (report: object): Promise<string> => ipcRenderer.invoke("perf-report", report),
};
contextBridge.exposeInMainWorld("infrarium", location.pathname === "/perf.html" ? perf : bridge);
