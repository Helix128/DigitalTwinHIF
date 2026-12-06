import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
// Tipografía autoalojada (funciona offline): Barlow para texto y cifras, Barlow Semi Condensed para rótulos.
import "@fontsource/barlow/400.css";
import "@fontsource/barlow/500.css";
import "@fontsource/barlow/600.css";
import "@fontsource/barlow-semi-condensed/500.css";
import "@fontsource/barlow-semi-condensed/600.css";
import "./index.css";
import { App } from "./App";
import { ApiProvider } from "./application/ApiContext";
import { appApi } from "./infrastructure/api/client";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <ApiProvider api={appApi}>
      <App />
    </ApiProvider>
  </StrictMode>,
);
