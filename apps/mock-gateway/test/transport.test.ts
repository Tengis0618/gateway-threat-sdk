import { describe, expect, it } from "vitest";
import { createMockGateway, createTestMerchant } from "../src/index";
import { BASE_URL, SHOP_ORIGIN, setup } from "./helpers";

async function sessionFor(t: ReturnType<typeof setup>) {
    const intent = await t.createIntent();
    return (await t.openSession(intent.clientSecret)).sessionToken;
}

const validation = (overrides: Record<string, string> = {}) => ({
    validationURL: "https://apple-pay-gateway-cert.apple.com/paymentservices/startSession",
    domainName: "shop.example",
    displayName: "Demo Shop",
    ...overrides,
});

describe("merchant validation", () => {
    it("accepts Apple's host and the intent's verified domain", async () => {
        const t = setup();
        const res = await t.call("/v1/validate-merchant", { credential: await sessionFor(t), body: validation() });
        expect(res.status).toBe(200);
    });

    // T7, G9: the gateway never calls a host the client chose.
    it.each([
        "https://169.254.169.254/latest/meta-data",
        "https://internal.gateway.local/admin",
        "http://apple-pay-gateway.apple.com/paymentservices/startSession",
        "https://apple-pay-gateway.apple.com.evil.example/x",
    ])("refuses validationURL %s", async (validationURL) => {
        const t = setup();
        const res = await t.call("/v1/validate-merchant", { credential: await sessionFor(t), body: validation({ validationURL }) });
        expect(res.status).toBe(422);
        expect(String(res.body.message)).toContain("Apple Pay");
    });

    // T7, G10: a client can't request a merchant session for another domain.
    it("refuses a domain other than the intent's verified one", async () => {
        const t = setup();
        const res = await t.call("/v1/validate-merchant", { credential: await sessionFor(t), body: validation({ domainName: "evil.example" }) });
        expect(res.status).toBe(422);
    });

    it("refuses an intent origin whose domain isn't verified with Apple", async () => {
        const merchant = createTestMerchant({ domains: ["other.example"] });
        const t = setup({ merchants: [merchant] });
        const secret = merchant.secretKey;
        const intent = await (await t.browser(`${BASE_URL}/v1/payment-intents`, {
            method: "POST",
            headers: { Authorization: `Bearer ${secret}`, "Content-Type": "application/json" },
            body: JSON.stringify({ reference: "R", total: { currency: "USD", amount: 1 }, countryCode: "US", origin: SHOP_ORIGIN }),
        })).json() as { clientSecret: string };
        const { sessionToken } = await t.openSession(intent.clientSecret);
        const res = await t.call("/v1/validate-merchant", { credential: sessionToken, body: validation() });
        expect(res.status).toBe(422);
    });
});

describe("CORS (G24)", () => {
    async function preflight(path: string, origin: string) {
        const t = setup();
        return t.gateway.app.request(`${BASE_URL}${path}`, {
            method: "OPTIONS",
            headers: { Origin: origin, "Access-Control-Request-Method": "POST", "Access-Control-Request-Headers": "authorization,idempotency-key" },
        });
    }

    it("allows a registered origin on client routes", async () => {
        const res = await preflight("/v1/payments", SHOP_ORIGIN);
        expect(res.headers.get("Access-Control-Allow-Origin")).toBe(SHOP_ORIGIN);
        expect(res.headers.get("Access-Control-Allow-Headers")?.toLowerCase()).toContain("idempotency-key");
    });

    it("gives an unregistered origin nothing", async () => {
        const res = await preflight("/v1/session", "https://evil.example");
        expect(res.headers.get("Access-Control-Allow-Origin")).toBeNull();
    });

    it("never answers CORS on merchant server routes", async () => {
        const res = await preflight("/v1/payment-intents", SHOP_ORIGIN);
        expect(res.headers.get("Access-Control-Allow-Origin")).toBeNull();
    });
});

describe("transport headers", () => {
    it("sends HSTS when serving TLS (G22)", async () => {
        const gateway = createMockGateway({ merchants: [createTestMerchant()], hsts: true });
        const res = await gateway.app.request(`${BASE_URL}/v1/session`, { method: "POST" });
        expect(res.headers.get("Strict-Transport-Security")).toContain("max-age=31536000");
    });

    it("rate-limits a credential (G25)", async () => {
        const t = setup({ rateLimitPerMinute: 3 });
        const statuses = [];
        for (let i = 0; i < 4; i++) statuses.push((await t.call("/v1/session", { credential: "pi_x_secret_y" })).status);
        expect(statuses).toEqual([401, 401, 401, 429]);
    });
});
