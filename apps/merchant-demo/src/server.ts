import { serve } from "@hono/node-server";
import { createMerchantApp } from "./app";

const env = process.env;

function required(name: string): string {
    const value = env[name];
    if (!value) {
        console.error(`[merchant-demo] Set ${name}. Copy apps/merchant-demo/.env.example to .env.local and fill it in.`);
        process.exit(1);
    }
    return value;
}

const { app } = createMerchantApp({
    gatewayUrl: env.GATEWAY_URL ?? "http://localhost:4010",
    secretKey: required("GATEWAY_SECRET_KEY"),
    webhookSecret: required("GATEWAY_WEBHOOK_SECRET"),
    origin: env.MERCHANT_ORIGIN ?? "https://localhost:5173",
    ...(env.GATEWAY_HEADER_PREFIX && { headerPrefix: env.GATEWAY_HEADER_PREFIX }),
});

const port = Number(env.PORT ?? 4020);
serve({ fetch: app.fetch, port });
console.log(`[merchant-demo] Listening on http://localhost:${port}`);
