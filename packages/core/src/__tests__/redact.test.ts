import { describe, expect, it, vi } from "vitest";
import { redactSecrets } from "../redact";
import { HttpClient } from "../http/client";

describe("redactSecrets", () => {
    it.each([
        ["Bearer sess_abc123def456", "Bearer [redacted]"],
        ["bad clientSecret pi_7Gx_secret_Qz9-x8 given", "bad clientSecret pi_[redacted] given"],
        ["key sk_mock_abcdefgh123 rejected", "key sk_[redacted] rejected"],
        ["sig whsec_mock_abcdefgh123", "sig whsec_[redacted]"],
        ["session sess_abcdefghijk expired", "session sess_[redacted] expired"],
    ])("masks %s", (input, expected) => {
        expect(redactSecrets(input)).toBe(expected);
    });

    it("leaves ordinary messages alone", () => {
        expect(redactSecrets("reference: must be at most 64 characters")).toBe("reference: must be at most 64 characters");
        expect(redactSecrets("payment pay_1 for intent pi_1")).toBe("payment pay_1 for intent pi_1");
    });
});

describe("HttpClient error messages", () => {
    // T5: a gateway that echoes a credential back must not put it into a GatewayError.
    it("redacts credentials from gateway error messages", async () => {
        const fetchImpl = vi.fn().mockResolvedValue(
            new Response(JSON.stringify({ message: "Unknown clientSecret pi_1_secret_abcDEF123 sent as Bearer pi_1_secret_abcDEF123" }), { status: 401 }),
        );
        const client = new HttpClient({ environment: "sandbox", baseUrl: "https://gateway.example.com", fetchImpl, maxRetries: 0 });
        const error = await client.request({ method: "POST", path: "/v1/session" }).catch((e: Error) => e);
        expect(String((error as Error).message)).not.toContain("abcDEF123");
    });
});
