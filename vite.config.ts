import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  // Relative asset paths, so the same build works at the root of a local
  // server and under /robot-risk-lab/ on GitHub Pages.
  base: "./",
  build: {
    // The pages: the live demo (index.html) and the docs.
    rollupOptions: {
      input: {
        main: "index.html",
        architecture: "docs/architecture.html",
        autonomy: "docs/autonomy.html",
        realControllers: "docs/real-controllers.html",
        designQuestions: "docs/design-questions.html",
        credibility: "docs/credibility.html",
      },
    },
  },
  // Rumoca's wasm-bindgen glue locates its .wasm with `new URL(..., import.meta.url)`.
  // Pre-bundling would move the glue away from the .wasm, so leave it as published.
  optimizeDeps: { exclude: ["@cognipilot/rumoca"] },
  worker: { format: "es" },
});
