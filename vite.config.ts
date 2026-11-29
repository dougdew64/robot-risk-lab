import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  // Rumoca's wasm-bindgen glue locates its .wasm with `new URL(..., import.meta.url)`.
  // Pre-bundling would move the glue away from the .wasm, so leave it as published.
  optimizeDeps: { exclude: ["@cognipilot/rumoca"] },
  worker: { format: "es" },
});
