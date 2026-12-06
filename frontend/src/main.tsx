import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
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
