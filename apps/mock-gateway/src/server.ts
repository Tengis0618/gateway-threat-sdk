// Runs the mock gateway as a local HTTP(S) server. For development only.
import { readFileSync } from "node:fs";
import { createServer as createHttpsServer } from "node:https";
import { serve } from "@hono/node-server";
import { createMockGateway } from "./app";
import { createTestMerchant } from "./config";

if (process.env.NODE_ENV === "production") {
    console.error("[mock-gateway] Refusing to start: NODE_ENV=production. This is a mock for tests and demos only.");
    process.exit(1);
}

const env = process.env;
const list = (value: string | undefined) => value?.split(",").map((v) => v.trim()).filter(Boolean);

const domains = list(env.MOCK_DOMAINS);
const allowedOrigins = list(env.MOCK_ALLOWED_ORIGINS);

const merchant = createTestMerchant({
    ...(env.MOCK_MERCHANT_SECRET_KEY && { secretKey: env.MOCK_MERCHANT_SECRET_KEY }),
    ...(env.MOCK_WEBHOOK_SECRET && { webhookSecret: env.MOCK_WEBHOOK_SECRET }),
    ...(env.MOCK_WEBHOOK_URL && { webhookUrl: env.MOCK_WEBHOOK_URL }),
    ...(domains && { domains }),
    ...(allowedOrigins && { allowedOrigins }),
});

const port = Number(env.MOCK_PORT ?? 4010);
const tls = env.MOCK_TLS_KEY && env.MOCK_TLS_CERT
    ? { key: readFileSync(env.MOCK_TLS_KEY), cert: readFileSync(env.MOCK_TLS_CERT) }
    : undefined;

const gateway = createMockGateway({
    merchants: [merchant],
    hsts: tls !== undefined,
    ...(env.MOCK_BASE_PATH && { basePath: env.MOCK_BASE_PATH }),
});
serve({
    fetch: gateway.app.fetch,
    port,
    ...(tls && { createServer: createHttpsServer, serverOptions: { ...tls, minVersion: "TLSv1.2" as const } }),
});

console.log(`[mock-gateway] Listening on ${tls ? "https" : "http"}://localhost:${port}${env.MOCK_BASE_PATH ?? ""}. Not for real payments.`);
console.log(`[mock-gateway] Merchant ${merchant.id}`);
if (!env.MOCK_MERCHANT_SECRET_KEY) console.log(`[mock-gateway]   secret key (generated):     ${merchant.secretKey}`);
if (!env.MOCK_WEBHOOK_SECRET) console.log(`[mock-gateway]   webhook secret (generated): ${merchant.webhookSecret}`);
console.log(`[mock-gateway]   allowed origins: ${merchant.allowedOrigins.join(", ")}`);
