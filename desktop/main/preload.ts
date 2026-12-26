import { contextBridge, ipcRenderer } from "electron";

export interface Refusal { code: string; message: string }

// The whole bridge. The interface gets no token, no Node and no file access.
const bridge = {
  pickFolder: (): Promise<string | undefined> => ipcRenderer.invoke("pick-folder"),
  /** Opens the system's own question. Answers with the reason when the project is not trusted. */
  trust: (project: string, connections: { provider: string; name: string }[], lang: string): Promise<string | undefined> => ipcRenderer.invoke("trust", project, connections, lang),
  /** Connects to a server the person declared. The system asks before the first time. */
  ask: (item: string, lang: string): Promise<Refusal | undefined> => ipcRenderer.invoke("ask", item, lang),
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
