import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { existsSync, readFileSync } from "node:fs";

const httpsCertificate = "certs/server.crt";
const httpsKey = "certs/server.key";
const httpsOptions = existsSync(httpsCertificate) && existsSync(httpsKey)
  ? { key: readFileSync(httpsKey), cert: readFileSync(httpsCertificate) }
  : undefined;

export default defineConfig({
  plugins: [react()],
  server: {
    host: "0.0.0.0",
    https: httpsOptions,
    proxy: {
      "/api": "http://127.0.0.1:3001",
    },
  },
  build: {
    rollupOptions: {
      input: {
        login: "index.html",
        employee: "karyawan.html",
        owner: "pemilik.html",
        admin: "admin.html",
      },
    },
  },
});
