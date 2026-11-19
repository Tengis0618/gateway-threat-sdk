import { defineConfig, loadEnv } from "vite";
import fs from "node:fs";
import path from "node:path";

const certDir = path.resolve(__dirname, ".certs");

export default defineConfig(({ command, mode }) => {
    const env = loadEnv(mode, __dirname, "");
    const baseUrl = env.VITE_GATEWAY_BASE_URL ?? "";
    const proxyTarget = env.GATEWAY_PROXY_TARGET;
    const merchantUrl = env.VITE_MERCHANT_URL ?? "/merchant";
    const merchantTarget = env.MERCHANT_PROXY_TARGET;

    // Relative URLs are same-origin, so forward them to the gateway and merchant server to avoid CORS.
    const proxy: Record<string, object> = {};
    if (baseUrl.startsWith("/") && proxyTarget) {
        proxy[`${baseUrl}/v1`] = { target: proxyTarget, changeOrigin: true, secure: true };
    }
    if (merchantUrl.startsWith("/") && merchantTarget) {
        proxy[merchantUrl] = {
            target: merchantTarget,
            changeOrigin: true,
            secure: true,
            rewrite: (p: string) => p.slice(merchantUrl.length) || "/",
        };
    }

    // Apple Pay needs HTTPS in the browser, but a production build doesn't need local certificates.
    const https =
        command === "serve"
            ? {
                  key: fs.readFileSync(path.join(certDir, "localhost+2-key.pem")),
                  cert: fs.readFileSync(path.join(certDir, "localhost+2.pem")),
              }
            : undefined;

    return {
        server: {
            port: 5173,
            ...(https && { https }),
            ...(Object.keys(proxy).length > 0 && { proxy }),
        },
        build: {
            target: "es2022", // src/main.ts uses top-level await
            outDir: "dist",
            sourcemap: true,
        },
    };
});
