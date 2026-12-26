import "@fontsource-variable/inter/wght.css";
import "./ds/tokens.css";
import "./ds/ds.css";
import "./app.css";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import { Providers } from "./ds";

createRoot(document.getElementById("root")!).render(<StrictMode><Providers><App /></Providers></StrictMode>);
