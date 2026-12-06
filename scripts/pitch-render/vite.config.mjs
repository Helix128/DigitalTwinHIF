import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";

const here = dirname(fileURLToPath(import.meta.url));
const frontend = resolve(here, "../../frontend");

// Empaqueta src/main.ts como un único script clásico (IIFE) para abrirlo por file:// sin servidor.
export default {
  root: here,
  base: "./",
  resolve: {
    alias: [
      { find: /^three$/, replacement: resolve(frontend, "node_modules/three/build/three.module.js") },
      { find: /^three\/addons\//, replacement: resolve(frontend, "node_modules/three/examples/jsm") + "/" },
    ],
  },
  server: { fs: { allow: [resolve(here, "../..")] } },
  build: {
    outDir: resolve(here, "dist"),
    emptyOutDir: true,
    minify: false,
    target: "es2022",
    rollupOptions: {
      input: resolve(here, "src/main.ts"),
      output: { format: "iife", entryFileNames: "scene.js", inlineDynamicImports: true },
    },
  },
};
