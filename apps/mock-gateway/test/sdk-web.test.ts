// @vitest-environment jsdom
// The real web SDK, against the in-process mock gateway, through the Apple Pay simulator.
import { afterEach, describe, expect, it } from "vitest";
import { GatewayPay } from "@sudoblessed/gateway-pay-web";
import { verifyWebhook } from "@sudoblessed/gateway-pay-server";
import { installSimulatedApplePay, type SimulatorOptions } from "../src/simulator";
import { BASE_URL, SHOP_ORIGIN, setup } from "./helpers";

let uninstall: (() => void) | undefined;
afterEach(() => uninstall?.());

async function payWith(simulator: SimulatorOptions = {}) {
    const t = setup();
    const sim = installSimulatedApplePay(window, simulator);
    uninstall = sim.uninstall;

    const intent = await t.createIntent(4999);
    const sdk = new GatewayPay({ now: t.now, environment: "sandbox", baseUrl: BASE_URL, domainName: "shop.example", fetch: t.browser });
    const prepared = await sdk.preparePayment({ clientSecret: intent.clientSecret });
    const result = await sdk.authorize(prepared).then(
        (response) => ({ response }),
        (error: unknown) => ({ error: error as { code?: string } }),
    );
    return { t, sim, intent, result };
}

describe("web SDK against the mock gateway", () => {
    it("completes an approved payment end to end", async () => {
        const { t, sim, intent, result } = await payWith();

        expect("response" in result && result.response).toMatchObject({ status: "AUTHORIZED", intentId: intent.id, total: { amount: 4999 } });
        expect(sim.record.merchantValidated).toBe(true);
        expect(sim.record.completedStatus).toBe(0);
        expect(sim.record.request?.total.amount).toBe("49.99");

        const hook = t.gateway.store.webhooks[0]!;
        expect(verifyWebhook(hook.body, hook.headers["X-Pay-Signature"], t.merchant.webhookSecret, { now: t.now }).type).toBe("payment.authorized");
    });

    it.each([["decline", "DECLINED"], ["fail", "FAILED"], ["pending", "PENDING"]] as const)(
        "reports a %s outcome without showing sheet success",
        async (outcome, status) => {
            const { sim, result } = await payWith({ outcome });
            expect("response" in result && result.response.status).toBe(status);
            expect(sim.record.completedStatus).toBe(1);
        },
    );

    // T1: a token for a different amount than the intent fails, and the sheet shows failure.
    it("fails when the wallet reports a different amount", async () => {
        const { sim, result } = await payWith({ overrideAmount: 1 });
        expect("error" in result && result.error.code).toBe("VALIDATION_FAILED");
        expect(sim.record.completedStatus).toBe(1);
    });

    it("reports cancellation", async () => {
        const { result } = await payWith({ cancel: true });
        expect("error" in result && result.error.code).toBe("USER_CANCELLED");
    });

    it("refuses a page on another origin", async () => {
        const t = setup();
        uninstall = installSimulatedApplePay(window).uninstall;
        const intent = await t.createIntent();
        const { inProcessFetch } = await import("../src/testing");
        const sdk = new GatewayPay({
            now: t.now,
            environment: "sandbox",
            baseUrl: BASE_URL,
            fetch: inProcessFetch(t.gateway, { origin: "https://evil.example" }),
        });
        await expect(sdk.preparePayment({ clientSecret: intent.clientSecret })).rejects.toMatchObject({ httpStatus: 403 });
        expect(SHOP_ORIGIN).not.toBe("https://evil.example");
    });

    // T8: a payment that was committed but whose response was lost is reported, not repeated.
    it.each([["a retry", 1], ["a status lookup", 3]] as const)(
        "recovers a lost payment response through %s",
        async (_how, times) => {
            const t = setup();
            uninstall = installSimulatedApplePay(window).uninstall;
            const { dropResponseAfterCommit } = await import("../src/testing");
            const faulty = dropResponseAfterCommit(t.browser, {
                match: (url, init) => url.pathname === "/v1/payments" && init?.method === "POST",
                times,
            });
            const intent = await t.createIntent(4999);
            const sdk = new GatewayPay({ now: t.now, environment: "sandbox", baseUrl: BASE_URL, domainName: "shop.example", fetch: faulty });

            const response = await sdk.authorize(await sdk.preparePayment({ clientSecret: intent.clientSecret }));

            expect(response.status).toBe("AUTHORIZED");
            expect(faulty.dropped).toBe(times);
            expect(t.gateway.store.payments.size).toBe(1);
            expect(t.gateway.store.webhooks).toHaveLength(1);
        },
        15_000,
    );
});
