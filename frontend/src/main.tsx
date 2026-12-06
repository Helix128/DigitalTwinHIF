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
import { OsmProvider } from "./application/osm/useOsmCity";
import { createWorkerOsmSource } from "./infrastructure/osm/workerOsmSource";

// Fuente OSM por streaming (Web Worker); solo se instancia al activar «Ciudad 2.5D».
const osmSource = createWorkerOsmSource();

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <ApiProvider api={appApi}>
      <OsmProvider source={osmSource}>
        <App />
      </OsmProvider>
    </ApiProvider>
  </StrictMode>,
);
