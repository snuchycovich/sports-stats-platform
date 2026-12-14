import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import type { Plugin } from "vite";
import { createServiceWorkerSource } from "./src/service-worker/create-service-worker-source";

/** Emits `sw.js` with the built files to precache; it only runs in production builds. */
const serviceWorker = (): Plugin => ({
  name: "statika-service-worker",
  apply: "build",
  enforce: "post",
  generateBundle(_options, bundle) {
    const assets = Object.keys(bundle).filter(
      (fileName) => fileName !== "index.html" && !fileName.endsWith(".map"),
    );
    this.emitFile({
      type: "asset",
      fileName: "sw.js",
      source: createServiceWorkerSource(["/index.html", ...assets.map((name) => `/${name}`)]),
    });
  },
});

export default defineConfig({
  plugins: [react(), tailwindcss(), serviceWorker()],
});
