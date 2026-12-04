import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { existsSync, readFileSync } from "node:fs";

const httpsCertificate = "certs/server.crt";
const httpsKey = "certs/server.key";
const httpsOptions = existsSync(httpsCertificate) && existsSync(httpsKey)
  ? { key: readFileSync(httpsKey), cert: readFileSync(httpsCertificate) }
  : undefined;

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    host: "0.0.0.0",
    https: httpsOptions,
    proxy: {
      "/api": "http://127.0.0.1:3001",
    },
  },
});
