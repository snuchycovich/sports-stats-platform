import { existsSync, readdirSync } from "node:fs";
import { relative } from "node:path";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import type { Plugin } from "vite";
import { createServiceWorkerSource } from "./src/service-worker/create-service-worker-source.ts";

/** Lists the files Vite copies from the public directory, such as the manifest and its icons. */
const publicFilesOf = (publicDir: string): readonly string[] =>
  publicDir === "" || !existsSync(publicDir)
    ? []
    : readdirSync(publicDir, { recursive: true, withFileTypes: true })
        .filter((entry) => entry.isFile())
        .map((entry) =>
          relative(publicDir, `${entry.parentPath}/${entry.name}`).replaceAll("\\", "/"),
        );

/**
 * Emits `sw.js` with the built files and the public files to precache; it only runs in production
 * builds.
 */
const serviceWorker = (): Plugin => {
  let publicDir = "";
  return {
    name: "statika-service-worker",
    apply: "build",
    enforce: "post",
    configResolved(config) {
      publicDir = config.publicDir;
    },
    generateBundle(_options, bundle) {
      const assets = Object.keys(bundle).filter(
        (fileName) => fileName !== "index.html" && !fileName.endsWith(".map"),
      );
      this.emitFile({
        type: "asset",
        fileName: "sw.js",
        source: createServiceWorkerSource([
          "/index.html",
          ...[...assets, ...publicFilesOf(publicDir)].map((name) => `/${name}`),
        ]),
      });
    },
  };
};

/**
 * Forwards the same-origin `/api` prefix to the API on its default local port, so the development
 * and preview servers behave like a deployment that serves the API under `/api`.
 */
const apiProxy = {
  "/api": {
    target: "http://localhost:3000",
    changeOrigin: true,
    rewrite: (path: string) => path.replace(/^\/api/, ""),
  },
};

export default defineConfig({
  plugins: [react(), tailwindcss(), serviceWorker()],
  server: { proxy: apiProxy },
  preview: {
    proxy: {
      "/api": {
        ...apiProxy["/api"],
        target: process.env["API_PREVIEW_TARGET"] ?? apiProxy["/api"].target,
      },
    },
  },
});
