import { fileURLToPath } from "node:url";
import { defineConfig, mergeConfig } from "vite";
import webConfig from "./vite.config.ts";

const fromWebRoot = (path: string): string => fileURLToPath(new URL(path, import.meta.url));

// Keep the read-only browser probe out of normal application builds.
export default mergeConfig(
  webConfig,
  defineConfig({
    build: {
      rolldownOptions: {
        input: {
          index: fromWebRoot("./index.html"),
          "design-system": fromWebRoot("./design-system.html"),
          "e2e-projection": fromWebRoot("./e2e/read-browser-projection.ts"),
        },
        preserveEntrySignatures: "exports-only",
        output: {
          entryFileNames: ({ name }) =>
            name === "e2e-projection" ? "e2e-projection.js" : "assets/[name]-[hash].js",
        },
      },
    },
  }),
);
