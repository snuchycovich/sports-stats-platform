import { defineConfig } from "tsdown";

// Decorators follow tsconfig.json: experimentalDecorators and emitDecoratorMetadata, which Nest
// needs to resolve constructor injection from design:paramtypes.
export default defineConfig({
  entry: ["src/main.ts"],
  platform: "node",
  format: "esm",
  fixedExtension: false,
  dts: false,
  deps: {
    // tsdown keeps this package's declared dependencies external and bundles everything else.
    // Workspace packages are declared too, so they are forced into the bundle.
    alwaysBundle: [/^@stats\//],
    // npm packages allowed in the bundle: the dependencies of the @stats/* packages. Any other
    // one fails the build, for example a package imported by apps/api but not declared there.
    onlyBundle: ["zod"],
  },
});
