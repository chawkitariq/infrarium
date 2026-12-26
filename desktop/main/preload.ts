import { contextBridge, ipcRenderer } from "electron";

// The whole bridge. The interface gets no token, no Node and no file access.
const bridge = {
  pickFolder: (): Promise<string | undefined> => ipcRenderer.invoke("pick-folder"),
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
