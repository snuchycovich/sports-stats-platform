import { configDefaults, defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    projects: [
      {
        test: {
          name: "unit",
          environment: "node",
          include: ["packages/*/src/**/*.test.ts", "apps/*/src/**/*.test.ts"],
          exclude: [...configDefaults.exclude, "**/*.int.test.ts", "apps/web/**"],
          typecheck: {
            enabled: true,
            include: ["packages/*/src/**/*.test.ts"],
            tsconfig: "tsconfig.unit.json",
          },
        },
      },
      {
        test: {
          name: "api",
          environment: "node",
          include: ["apps/api/src/**/*.int.test.ts"],
        },
      },
      {
        // Component tests. CSS imports resolve to empty modules (Vitest's default `css` option),
        // so styles.css and Tailwind never run here; the e2e tests cover the built CSS.
        test: {
          name: "web",
          environment: "jsdom",
          include: ["apps/web/src/**/*.test.{ts,tsx}"],
        },
      },
    ],
  },
});
