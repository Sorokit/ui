import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import path from "path";
import { defineConfig } from "vite";

/**
 * Production build of the demo wallet app (index.html -> dist-app).
 *
 * Used by Lighthouse CI so performance budgets measure the production bundle,
 * not the slower Vite dev server with its HMR client and unbundled modules.
 */
export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
  build: {
    outDir: "dist-app",
    emptyOutDir: true,
  },
});
