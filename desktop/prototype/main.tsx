import "@fontsource-variable/inter/wght.css";
import "../src/ds/tokens.css";
import "../src/ds/ds.css";
import "../src/app.css";
import { createRoot } from "react-dom/client";
import { Providers } from "../src/ds";
import { sayIn } from "../src/ds/words";
import { App } from "./App";

sayIn("fr");

createRoot(document.getElementById("root")!).render(<Providers><App /></Providers>);
