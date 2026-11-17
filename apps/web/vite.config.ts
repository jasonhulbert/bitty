/// <reference types="vitest/config" />
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [react()],
  // One .env at the repo root serves both apps. Only VITE_ values reach the browser.
  envDir: "../..",
  server: {
    // The Node service owns /api. See apps/server.
    proxy: { "/api": `http://localhost:${process.env.API_PORT ?? 8787}` },
  },
  test: { environment: "jsdom" },
});
