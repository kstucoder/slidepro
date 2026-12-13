import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// Ilova botning serverida /app/ manzilidan beriladi
export default defineConfig({
  base: "/app/",
  plugins: [react()],
  build: { outDir: "dist", emptyOutDir: true, sourcemap: false },
  server: { proxy: { "/api": "http://localhost:3000" } },
});
