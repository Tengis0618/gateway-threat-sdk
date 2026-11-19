import { describe, expect, it } from "vitest";
import { signWebhookPayload, verifyWebhook, WebhookVerificationError } from "../webhooks";

const secret = "whsec_test_fixture";
const body = JSON.stringify({ id: "evt_1", type: "payment.authorized", createdAt: "2026-01-01T00:00:00Z", data: { id: "pay_1" } });
const nowMs = 1_800_000_000_000;
const now = () => nowMs;
const t = Math.floor(nowMs / 1000);

describe("verifyWebhook", () => {
    it("returns the event for a valid, fresh signature", () => {
        const header = signWebhookPayload(secret, body, t);
        expect(verifyWebhook(body, header, secret, { now }).type).toBe("payment.authorized");
    });

    // T3: a forged webhook must not be able to mark an order as paid.
    it("rejects a signature made with a different secret", () => {
        const header = signWebhookPayload("whsec_attacker", body, t);
        expect(() => verifyWebhook(body, header, secret, { now })).toThrow(WebhookVerificationError);
    });

    it("rejects a body changed after signing", () => {
        const header = signWebhookPayload(secret, body, t);
        const tampered = body.replace("payment.authorized", "payment.captured");
        expect(() => verifyWebhook(tampered, header, secret, { now })).toThrow("does not match");
    });

    // T3, T8: an old, captured webhook can't be replayed.
    it("rejects a stale timestamp", () => {
        const header = signWebhookPayload(secret, body, t - 301);
        expect(() => verifyWebhook(body, header, secret, { now })).toThrow("tolerance");
    });

    it("rejects a timestamp changed after signing", () => {
        const header = signWebhookPayload(secret, body, t - 1000).replace(`t=${t - 1000}`, `t=${t}`);
        expect(() => verifyWebhook(body, header, secret, { now })).toThrow("does not match");
    });

    it("rejects missing and malformed headers", () => {
        expect(() => verifyWebhook(body, undefined, secret, { now })).toThrow("Missing");
        expect(() => verifyWebhook(body, "nonsense", secret, { now })).toThrow("Malformed");
        expect(() => verifyWebhook(body, `t=${t}`, secret, { now })).toThrow("Malformed");
    });

    it("refuses to verify without a secret", () => {
        const header = signWebhookPayload(secret, body, t);
        expect(() => verifyWebhook(body, header, "", { now })).toThrow("not configured");
    });

    it("accepts any matching v1 signature during secret rotation", () => {
        const header = `${signWebhookPayload("whsec_old", body, t)},v1=${signWebhookPayload(secret, body, t).split("v1=")[1]}`;
        expect(verifyWebhook(body, header, secret, { now }).id).toBe("evt_1");
    });
});
