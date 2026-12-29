import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { loadEnv } from "vite";
import { defineConfig } from "vitest/config";

const env = loadEnv("development", import.meta.dirname, "");
const backend = `http://127.0.0.1:${env.PORT || 3001}`;

export default defineConfig({
  root: "web",
  plugins: [tailwindcss(), react()],
  server: { port: 5173, proxy: { "/api": { target: backend, ws: true, xfwd: true } } },
  test: { root: import.meta.dirname, include: ["tests/**/*.test.ts"] },
});
