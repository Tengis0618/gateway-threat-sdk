import { defineConfig } from "tsup";

export default defineConfig({
    entry: ["src/index.ts", "src/testing.ts", "src/simulator.ts", "src/server.ts"],
    format: ["esm"],
    // tsup passes baseUrl to the declaration build, which TypeScript 6 deprecates.
    dts: { entry: ["src/index.ts", "src/testing.ts", "src/simulator.ts"], compilerOptions: { ignoreDeprecations: "6.0" } },
    sourcemap: true,
    clean: true,
    target: "node20",
    platform: "neutral",
    external: [/^node:/, "hono", "@hono/node-server", /^@gateway\//],
});
