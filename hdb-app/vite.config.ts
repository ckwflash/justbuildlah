import { defineConfig } from "vite";

// Browser build for the HDB Checker ticket-02 slice. Output goes to
// dist/public so the Node server can serve it directly (Cloud Run layout:
// one service, static assets + analysis operation from the same container).
export default defineConfig({
  root: "web",
  base: "/",
  build: {
    outDir: "../dist/public",
    emptyOutDir: true,
    target: "es2022",
  },
  server: {
    port: 5174,
    proxy: {
      "/api": "http://localhost:8080",
    },
  },
});
