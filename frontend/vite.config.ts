import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

/** Chunks propios para dependencias pesadas: el bundle principal queda solo con la app. */
const VENDOR_CHUNKS: Record<string, RegExp> = {
  maplibre: /[\\/]node_modules[\\/](\.pnpm[\\/])?(@maplibre|maplibre-gl)/,
  recharts: /[\\/]node_modules[\\/](\.pnpm[\\/])?(recharts|d3-|victory-vendor|@reduxjs|redux|immer|reselect)/,
  react: /[\\/]node_modules[\\/](\.pnpm[\\/])?(react|react-dom|scheduler)[@\\/]/,
};

export default defineConfig({
  plugins: [react(), tailwindcss()],
  build: {
    // maplibre-gl minificado pesa ~1.07 MB por sí solo (vendor, cacheable aparte); el chunk de la app queda <50 kB.
    chunkSizeWarningLimit: 1100,
    rollupOptions: {
      output: {
        manualChunks(id: string) {
          for (const [name, re] of Object.entries(VENDOR_CHUNKS)) if (re.test(id)) return name;
          return undefined;
        },
      },
    },
  },
});
