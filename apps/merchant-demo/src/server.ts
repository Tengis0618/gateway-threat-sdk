import { serve } from "@hono/node-server";
import { createMerchantApp } from "./app";

const env = process.env;
for (const name of ["GATEWAY_SECRET_KEY", "GATEWAY_WEBHOOK_SECRET"]) {
    if (!env[name]) {
        console.error(`[merchant-demo] Set ${name}. Copy apps/merchant-demo/.env.example to .env.local and fill it in.`);
        process.exit(1);
    }
}

const { app } = createMerchantApp({
    gatewayUrl: env.GATEWAY_URL ?? "http://localhost:4010",
    secretKey: env.GATEWAY_SECRET_KEY!,
    webhookSecret: env.GATEWAY_WEBHOOK_SECRET!,
    origin: env.MERCHANT_ORIGIN ?? "https://localhost:5173",
    ...(env.GATEWAY_HEADER_PREFIX && { headerPrefix: env.GATEWAY_HEADER_PREFIX }),
});

const port = Number(env.PORT ?? 4020);
serve({ fetch: app.fetch, port });
console.log(`[merchant-demo] Listening on http://localhost:${port}`);
