import { defineConfig } from "tsup";

export default defineConfig({
    entry: ["src/index.ts", "src/testing.ts", "src/simulator.ts", "src/server.ts"],
    format: ["esm"],
    dts: { entry: ["src/index.ts", "src/testing.ts", "src/simulator.ts"] },
    sourcemap: true,
    clean: true,
    target: "node20",
    platform: "neutral",
    external: [/^node:/, "hono", "@hono/node-server", /^@gateway\//],
});
