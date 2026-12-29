import { GatewayServerClient } from "@sudoblessed/gateway-pay-server";
import { createMockGateway, createTestMerchant, type MockGatewayOptions } from "../src/index";
import { createMockToken, inProcessFetch } from "../src/testing";

export const BASE_URL = "https://gateway.test";
export const SHOP_ORIGIN = "https://shop.example";

/** A mock gateway with one merchant, a movable clock and a server client for that merchant. */
export function setup(overrides: Partial<MockGatewayOptions> = {}) {
    let clock = Date.parse("2026-11-20T10:00:00Z");
    const merchant = createTestMerchant();
    const gateway = createMockGateway({ merchants: [merchant], now: () => clock, ...overrides });
    const server = new GatewayServerClient({
        baseUrl: BASE_URL,
        secretKey: merchant.secretKey,
        fetch: inProcessFetch(gateway),
    });
    const browser = inProcessFetch(gateway, { origin: SHOP_ORIGIN });

    /** Sends a request the way a client could, with any credential and body. */
    async function call(path: string, init: { method?: string; credential?: string; body?: unknown; headers?: Record<string, string>; idempotencyKey?: string | null } = {}) {
        // Payments require an Idempotency-Key; pass null to leave it out.
        const key = init.idempotencyKey === undefined
            ? (path === "/v1/payments" ? crypto.randomUUID() : undefined)
            : init.idempotencyKey ?? undefined;
        const res = await browser(`${BASE_URL}${path}`, {
            method: init.method ?? "POST",
            headers: {
                "Content-Type": "application/json",
                ...(key !== undefined && { "Idempotency-Key": key }),
                ...(init.credential !== undefined && { Authorization: `Bearer ${init.credential}` }),
                ...init.headers,
            },
            ...(init.body !== undefined && { body: JSON.stringify(init.body) }),
        });
        return { status: res.status, body: (await res.json()) as Record<string, unknown>, headers: res.headers };
    }

    async function createIntent(amount = 4999, currency = "USD") {
        return server.createPaymentIntent({
            reference: "ORDER-1",
            total: { currency, amount },
            countryCode: "US",
            origin: SHOP_ORIGIN,
        });
    }

    async function openSession(clientSecret: string) {
        const res = await call("/v1/session", { credential: clientSecret });
        return res.body as { sessionToken: string } & Record<string, unknown>;
    }

    return {
        gateway,
        merchant,
        server,
        browser,
        call,
        createIntent,
        openSession,
        createMockToken,
        advance(ms: number) { clock += ms; },
        now: () => clock,
    };
}
