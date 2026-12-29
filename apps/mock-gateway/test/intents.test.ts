import { describe, expect, it } from "vitest";
import { GatewayServerClient } from "@sudoblessed/gateway-pay-server";
import { createTestMerchant, createMockGateway } from "../src/index";
import { inProcessFetch } from "../src/testing";
import { BASE_URL, SHOP_ORIGIN, setup } from "./helpers";

describe("payment intents (merchant server)", () => {
    // G1: only the merchant server's secret key can create an intent.
    it("requires a valid secret key", async () => {
        const t = setup();
        const intent = { reference: "R", total: { currency: "USD", amount: 1 }, countryCode: "US", origin: SHOP_ORIGIN };
        expect((await t.call("/v1/payment-intents", { body: intent })).status).toBe(401);
        expect((await t.call("/v1/payment-intents", { credential: "sk_mock_wrong", body: intent })).status).toBe(401);
    });

    it("only accepts an origin the merchant registered", async () => {
        const t = setup();
        await expect(
            t.server.createPaymentIntent({ reference: "R", total: { currency: "USD", amount: 1 }, countryCode: "US", origin: "https://evil.example" }),
        ).rejects.toMatchObject({ code: "VALIDATION_FAILED" });
    });

    it("returns a clientSecret and an expiry of 15 minutes or less", async () => {
        const t = setup();
        const intent = await t.createIntent();
        expect(intent.clientSecret).toMatch(new RegExp(`^${intent.id}_secret_`));
        expect(Date.parse(intent.expiresAt) - Date.parse(intent.createdAt)).toBeLessThanOrEqual(15 * 60_000);
    });

    // G5: one merchant can't read another's objects.
    it("hides one merchant's intents and payments from another", async () => {
        const a = createTestMerchant();
        const b = createTestMerchant();
        const gateway = createMockGateway({ merchants: [a, b] });
        const serverA = new GatewayServerClient({ baseUrl: BASE_URL, secretKey: a.secretKey, fetch: inProcessFetch(gateway) });
        const serverB = new GatewayServerClient({ baseUrl: BASE_URL, secretKey: b.secretKey, fetch: inProcessFetch(gateway) });

        const intent = await serverA.createPaymentIntent({
            reference: "R", total: { currency: "USD", amount: 1 }, countryCode: "US", origin: SHOP_ORIGIN,
        });
        await expect(serverB.retrievePaymentIntent(intent.id)).rejects.toMatchObject({ httpStatus: 404 });
        await expect(serverA.retrievePaymentIntent(intent.id)).resolves.toMatchObject({ id: intent.id });
    });
});

describe("client credentials", () => {
    // T2, G4: a secret key must never work from a client.
    it("refuses a secret key at the client session endpoint", async () => {
        const t = setup();
        const res = await t.call("/v1/session", { credential: t.merchant.secretKey });
        expect(res.status).toBe(401);
    });

    // G3: a clientSecret is single-use.
    it("rejects a reused clientSecret", async () => {
        const t = setup();
        const { clientSecret } = await t.createIntent();
        expect((await t.call("/v1/session", { credential: clientSecret })).status).toBe(200);
        const reused = await t.call("/v1/session", { credential: clientSecret });
        expect(reused.status).toBe(409);
        expect(reused.body.code).toBe("CONFLICT");
    });

    // G3: a clientSecret expires.
    it("rejects an expired clientSecret", async () => {
        const t = setup();
        const { clientSecret } = await t.createIntent();
        t.advance(15 * 60_000);
        const res = await t.call("/v1/session", { credential: clientSecret });
        expect(res.status).toBe(403);
        expect(res.body.code).toBe("SESSION_EXPIRED");
    });

    it("rejects an unknown clientSecret", async () => {
        const t = setup();
        expect((await t.call("/v1/session", { credential: "pi_x_secret_guess" })).status).toBe(401);
    });

    // G2: the intent is bound to one origin.
    it("rejects a session request from the wrong origin", async () => {
        const t = setup();
        const { clientSecret } = await t.createIntent();
        const res = await t.call("/v1/session", { credential: clientSecret, headers: { Origin: "https://evil.example" } });
        expect(res.status).toBe(403);
        expect(res.body.code).toBe("FORBIDDEN_ORIGIN");
    });

    it("rejects an expired session token", async () => {
        const t = setup();
        const { clientSecret } = await t.createIntent();
        const { sessionToken } = await t.openSession(clientSecret);
        t.advance(10 * 60_000);
        const token = t.createMockToken({ amount: 4999, currency: "USD" });
        const res = await t.call("/v1/payments", { credential: sessionToken, body: { token }, headers: { "Idempotency-Key": crypto.randomUUID() } });
        expect(res.status).toBe(403);
    });
});

describe("payments", () => {
    // T1, G2: a client can't set the amount.
    it("ignores any amount the client sends and charges the intent's total", async () => {
        const t = setup();
        const { clientSecret } = await t.createIntent(4999);
        const { sessionToken } = await t.openSession(clientSecret);
        const token = t.createMockToken({ amount: 4999, currency: "USD" });

        const res = await t.call("/v1/payments", {
            credential: sessionToken,
            body: { token, request: { total: { currency: "USD", amount: 1 } }, total: { currency: "USD", amount: 1 } },
        });
        expect(res.status).toBe(200);
        expect(res.body.total).toEqual({ currency: "USD", amount: 4999 });
    });

    // T1, G12: a token for a different amount than the intent is refused.
    it("rejects a token whose amount doesn't match the intent", async () => {
        const t = setup();
        const { clientSecret } = await t.createIntent(4999);
        const { sessionToken } = await t.openSession(clientSecret);
        const res = await t.call("/v1/payments", {
            credential: sessionToken,
            body: { token: t.createMockToken({ amount: 1, currency: "USD" }) },
        });
        expect(res.status).toBe(422);
        expect(String(res.body.message)).toContain("does not match");
    });

    // ADR 0003: the mock never processes a real token.
    it("rejects anything that isn't a mock token", async () => {
        const t = setup();
        const { clientSecret } = await t.createIntent();
        const { sessionToken } = await t.openSession(clientSecret);
        const real = { paymentData: { version: "EC_v1", data: "ciphertext", signature: "real-signature", header: { transactionId: "t" } } };
        const res = await t.call("/v1/payments", { credential: sessionToken, body: { token: real } });
        expect(res.status).toBe(422);
        expect(String(res.body.message)).toContain("Only mock tokens");
    });

    it("requires a session token", async () => {
        const t = setup();
        const { clientSecret } = await t.createIntent();
        const token = t.createMockToken({ amount: 4999, currency: "USD" });
        // A clientSecret is not a session token.
        expect((await t.call("/v1/payments", { credential: clientSecret, body: { token } })).status).toBe(401);
    });

    // T3, G18, G19: the merchant confirms through a signed webhook and a server lookup.
    it("sends a signed webhook and exposes the payment to the merchant", async () => {
        const t = setup();
        const intent = await t.createIntent();
        const { sessionToken } = await t.openSession(intent.clientSecret);
        const res = await t.call("/v1/payments", {
            credential: sessionToken,
            body: { token: t.createMockToken({ amount: 4999, currency: "USD", outcome: "decline" }) },
        });
        expect(res.body.status).toBe("DECLINED");

        const [hook] = t.gateway.store.webhooks;
        expect(hook!.event.type).toBe("payment.declined");
        const { verifyWebhook } = await import("@sudoblessed/gateway-pay-server");
        expect(verifyWebhook(hook!.body, hook!.headers["X-Pay-Signature"], t.merchant.webhookSecret, { now: t.now }).data).toMatchObject({ id: res.body.id });

        await expect(t.server.retrievePayment(String(res.body.id))).resolves.toMatchObject({ status: "DECLINED" });
        await expect(t.server.retrievePaymentIntent(intent.id)).resolves.toMatchObject({ status: "failed" });
    });

    it("returns a request ID on every response", async () => {
        const t = setup();
        const res = await t.browser(`${BASE_URL}/v1/session`, { method: "POST" });
        expect(res.headers.get("X-Request-Id")).toMatch(/^req_/);
    });

    // G8: oversized bodies are refused before parsing.
    it("refuses a request body over 64 KB", async () => {
        const t = setup();
        const res = await t.call("/v1/payment-intents", {
            credential: t.merchant.secretKey,
            body: { reference: "R", total: { currency: "USD", amount: 1 }, countryCode: "US", origin: SHOP_ORIGIN, description: "x".repeat(70_000) },
        });
        expect(res.status).toBe(413);
    });

    // G7: the gateway validates again, whatever the SDK checked.
    it("rejects an intent whose line items don't add up to the total", async () => {
        const t = setup();
        const res = await t.call("/v1/payment-intents", {
            credential: t.merchant.secretKey,
            body: { reference: "R", total: { currency: "USD", amount: 1000 }, lineItems: [{ label: "A", amount: 1 }], countryCode: "US", origin: SHOP_ORIGIN },
        });
        expect(res.status).toBe(422);
        expect(String(res.body.message)).toContain("add up");
    });
});
