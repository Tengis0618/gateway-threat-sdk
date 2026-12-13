import { defineConfig } from "tsup";

export default defineConfig({
    entry: ["src/server.ts", "src/app.ts"],
    format: ["esm"],
    dts: false,
    sourcemap: true,
    clean: true,
    target: "node20",
    external: ["hono", "@hono/node-server", /^@gateway\//],
});
