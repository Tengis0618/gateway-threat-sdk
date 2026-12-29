import { describe, expect, it } from "vitest";
import { createMockGateway, createTestMerchant, createMockToken } from "@gateway/mock-gateway";
import { inProcessFetch } from "@gateway/mock-gateway/testing";
import { signWebhookPayload } from "@sudoblessed/gateway-pay-server";
import { createMerchantApp } from "../src/app";

const ORIGIN = "https://shop.example";

function setup() {
    const merchant = createTestMerchant({ webhookUrl: "https://merchant.test/webhooks" });
    // Deliver the mock's webhooks straight into the merchant app, which is created below.
    const target: { app?: ReturnType<typeof createMerchantApp>["app"] } = {};
    const gateway = createMockGateway({
        merchants: [merchant],
        deliverWebhook: async (_url, body, headers) => {
            await target.app!.request("/webhooks", { method: "POST", body, headers });
        },
    });
    const shop = createMerchantApp({
        gatewayUrl: "https://gateway.test",
        secretKey: merchant.secretKey,
        webhookSecret: merchant.webhookSecret,
        origin: ORIGIN,
        fetch: inProcessFetch(gateway),
    });
    target.app = shop.app;
    return { gateway, merchant, shop, browser: inProcessFetch(gateway, { origin: ORIGIN }) };
}

async function pay(browser: typeof fetch, clientSecret: string, amount: number) {
    const session = await (await browser("https://gateway.test/v1/session", {
        method: "POST", headers: { Authorization: `Bearer ${clientSecret}` },
    })).json() as { sessionToken: string };
    return browser("https://gateway.test/v1/payments", {
        method: "POST",
        headers: { Authorization: `Bearer ${session.sessionToken}`, "Idempotency-Key": crypto.randomUUID(), "Content-Type": "application/json" },
        body: JSON.stringify({ token: createMockToken({ amount, currency: "USD" }) }),
    });
}

describe("merchant demo", () => {
    it("prices the order on the server, whatever the browser sends", async () => {
        const { shop } = setup();
        const res = await shop.app.request("/checkout", {
            method: "POST",
            body: JSON.stringify({ product: "coffee", amount: 1, total: { currency: "USD", amount: 1 } }),
        });
        expect(((await res.json()) as { total: unknown }).total).toEqual({ currency: "USD", amount: 450 });
    });

    // T3: the order is confirmed by the gateway's signed webhook, not by the browser.
    it("marks the order paid only after a verified webhook", async () => {
        const { shop, browser } = setup();
        const checkout = await (await shop.app.request("/checkout", { method: "POST", body: "{}" })).json() as { clientSecret: string; intentId: string };
        expect(((await (await shop.app.request(`/orders/${checkout.intentId}`)).json()) as { status: string }).status).toBe("awaiting_payment");

        expect((await pay(browser, checkout.clientSecret, 450)).status).toBe(200);

        const order = await (await shop.app.request(`/orders/${checkout.intentId}`)).json();
        expect(order).toMatchObject({ status: "AUTHORIZED" });
    });

    it("rejects a forged webhook and leaves the order unpaid", async () => {
        const { shop } = setup();
        const checkout = await (await shop.app.request("/checkout", { method: "POST", body: "{}" })).json() as { intentId: string };
        const body = JSON.stringify({ id: "evt_x", type: "payment.authorized", createdAt: "", data: { id: "pay_x", intentId: checkout.intentId, status: "AUTHORIZED" } });

        const res = await shop.app.request("/webhooks", {
            method: "POST",
            body,
            headers: { "X-Pay-Signature": signWebhookPayload("whsec_attacker", body, Math.floor(Date.now() / 1000)) },
        });
        expect(res.status).toBe(400);
        expect(((await (await shop.app.request(`/orders/${checkout.intentId}`)).json()) as { status: string }).status).toBe("awaiting_payment");
    });
});
