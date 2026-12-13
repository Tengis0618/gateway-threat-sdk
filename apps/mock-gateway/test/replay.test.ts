import { describe, expect, it } from "vitest";
import { setup } from "./helpers";

async function paidSession() {
    const t = setup();
    const intent = await t.createIntent(4999);
    const { sessionToken } = await t.openSession(intent.clientSecret);
    return { t, intent, sessionToken };
}

describe("replay protection", () => {
    it("requires an Idempotency-Key for payments", async () => {
        const { t, sessionToken } = await paidSession();
        const token = t.createMockToken({ amount: 4999, currency: "USD" });
        const res = await t.call("/v1/payments", { credential: sessionToken, body: { token }, idempotencyKey: null });
        expect(res.status).toBe(400);
    });

    // G16: a retry of the same request returns the original result and charges once.
    it("replays the original response for the same key and body", async () => {
        const { t, sessionToken } = await paidSession();
        const body = { token: t.createMockToken({ amount: 4999, currency: "USD" }) };
        const key = crypto.randomUUID();

        const first = await t.call("/v1/payments", { credential: sessionToken, body, idempotencyKey: key });
        const retry = await t.call("/v1/payments", { credential: sessionToken, body, idempotencyKey: key });

        expect(first.status).toBe(200);
        expect(retry.status).toBe(200);
        expect(retry.body).toEqual(first.body);
        expect(retry.headers.get("Idempotent-Replayed")).toBe("true");
        expect(t.gateway.store.payments.size).toBe(1);
        expect(t.gateway.store.webhooks).toHaveLength(1);
    });

    // G15: a key can't be reused for a different request.
    it("returns 409 for the same key with a different body", async () => {
        const { t, sessionToken } = await paidSession();
        const key = crypto.randomUUID();
        await t.call("/v1/payments", { credential: sessionToken, body: { token: t.createMockToken({ amount: 4999, currency: "USD" }) }, idempotencyKey: key });

        const other = await t.call("/v1/payments", {
            credential: sessionToken,
            body: { token: t.createMockToken({ amount: 4999, currency: "USD" }) },
            idempotencyKey: key,
        });
        expect(other.status).toBe(409);
        expect(String(other.body.message)).toContain("different request");
    });

    // G3: a session pays once.
    it("refuses a second payment on the same session", async () => {
        const { t, sessionToken } = await paidSession();
        await t.call("/v1/payments", { credential: sessionToken, body: { token: t.createMockToken({ amount: 4999, currency: "USD" }) } });
        const again = await t.call("/v1/payments", { credential: sessionToken, body: { token: t.createMockToken({ amount: 4999, currency: "USD" }) } });
        expect(again.status).toBe(409);
        expect(String(again.body.message)).toContain("session has already been used");
    });

    // G17: a captured token can't be replayed on another intent.
    it("refuses an Apple Pay token that was already used", async () => {
        const { t, sessionToken } = await paidSession();
        const token = t.createMockToken({ amount: 4999, currency: "USD", transactionId: "tx-replayed" });
        expect((await t.call("/v1/payments", { credential: sessionToken, body: { token } })).status).toBe(200);

        const second = await t.createIntent(4999);
        const { sessionToken: other } = await t.openSession(second.clientSecret);
        const replay = await t.call("/v1/payments", { credential: other, body: { token } });
        expect(replay.status).toBe(409);
        expect(String(replay.body.message)).toContain("token has already been used");
    });

    // A session exchange that lost its response can be retried with the same key.
    it("replays a session exchange retried with the same key", async () => {
        const t = setup();
        const { clientSecret } = await t.createIntent();
        const key = crypto.randomUUID();
        const first = await t.call("/v1/session", { credential: clientSecret, idempotencyKey: key });
        const retry = await t.call("/v1/session", { credential: clientSecret, idempotencyKey: key });
        expect(retry.status).toBe(200);
        expect(retry.body.sessionToken).toBe(first.body.sessionToken);
        // Without the key, the used clientSecret is refused.
        expect((await t.call("/v1/session", { credential: clientSecret })).status).toBe(409);
    });

    // G18: a client that lost the response can look up what happened.
    it("reports the session's payment, or 404 when there is none", async () => {
        const { t, sessionToken } = await paidSession();
        expect((await t.call("/v1/session/payment", { method: "GET", credential: sessionToken })).status).toBe(404);

        const paid = await t.call("/v1/payments", { credential: sessionToken, body: { token: t.createMockToken({ amount: 4999, currency: "USD" }) } });
        t.advance(60 * 60_000);
        const lookup = await t.call("/v1/session/payment", { method: "GET", credential: sessionToken });
        expect(lookup.status).toBe(200);
        expect(lookup.body.id).toBe(paid.body.id);
    });

    it("doesn't let one session's key collide with another's", async () => {
        const t = setup();
        const a = await t.createIntent(4999);
        const b = await t.createIntent(4999);
        const { sessionToken: sa } = await t.openSession(a.clientSecret);
        const { sessionToken: sb } = await t.openSession(b.clientSecret);
        const key = crypto.randomUUID();
        expect((await t.call("/v1/payments", { credential: sa, body: { token: t.createMockToken({ amount: 4999, currency: "USD" }) }, idempotencyKey: key })).status).toBe(200);
        expect((await t.call("/v1/payments", { credential: sb, body: { token: t.createMockToken({ amount: 4999, currency: "USD" }) }, idempotencyKey: key })).status).toBe(200);
    });
});
