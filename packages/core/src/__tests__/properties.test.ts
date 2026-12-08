// Property-based tests (fast-check): each one checks a rule against hundreds of generated
// inputs, including edge cases a hand-written example would miss.
import fc from "fast-check";
import { afterEach, describe, expect, it, vi } from "vitest";
import { currencyExponent, formatMinorUnits } from "../currency";
import { redactSecrets } from "../redact";
import { assertSecureBaseUrl, isApplePayValidationUrl, isLoopbackHost } from "../transport";
import {
    authorizeOptionsSchema,
    merchantSessionSchema,
    paymentIntentRequestSchema,
    paymentResponseSchema,
} from "../validation/schemas";
import { validateResponse } from "../validation/validate";
import { GatewayError, ErrorCode } from "../types/error";
import { HttpClient } from "../http/client";

const currencies = fc.oneof(
    fc.constantFrom("USD", "EUR", "MNT", "JPY", "KRW", "VND", "KWD", "BHD", "TND", "CLF"),
    fc.stringMatching(/^[A-Z]{3}$/),
);
const safeInteger = fc.integer({ min: -Number.MAX_SAFE_INTEGER, max: Number.MAX_SAFE_INTEGER });

describe("amounts (T13)", () => {
    it("formats every safe integer exactly, with the currency's number of decimals", () => {
        fc.assert(
            fc.property(safeInteger, currencies, (amount, currency) => {
                const text = formatMinorUnits(amount, currency);
                const exponent = currencyExponent(currency);
                const shape = exponent === 0 ? /^-?(0|[1-9]\d*)$/ : new RegExp(`^-?(0|[1-9]\\d*)\\.\\d{${exponent}}$`);
                expect(text).toMatch(shape);
                // Removing the decimal point gives back the exact amount: no floating-point drift.
                expect(BigInt(text.replace(".", ""))).toBe(BigInt(amount));
            }),
        );
    });

    it("refuses anything that isn't a safe integer", () => {
        fc.assert(
            fc.property(fc.double().filter((d) => !Number.isSafeInteger(d)), currencies, (amount, currency) => {
                expect(() => formatMinorUnits(amount, currency)).toThrow(RangeError);
            }),
        );
    });
});

describe("validation (T1, T13)", () => {
    const base = { reference: "R", countryCode: "US", origin: "https://shop.example" };

    it("accepts line items exactly when they add up to the total", () => {
        fc.assert(
            fc.property(
                fc.array(fc.integer({ min: -1_000_000, max: 1_000_000 }), { minLength: 1, maxLength: 12 }),
                fc.integer({ min: 0, max: 10_000_000 }),
                (amounts, total) => {
                    const lineItems = amounts.map((amount, i) => ({ label: `Item ${i}`, amount }));
                    const parsed = paymentIntentRequestSchema.safeParse({ ...base, total: { currency: "USD", amount: total }, lineItems });
                    expect(parsed.success).toBe(amounts.reduce((sum, a) => sum + a, 0) === total);
                },
            ),
        );
    });

    it("always accepts line items whose total is their sum", () => {
        fc.assert(
            fc.property(fc.array(fc.integer({ min: 0, max: 1_000_000 }), { minLength: 1, maxLength: 50 }), (amounts) => {
                const total = amounts.reduce((sum, a) => sum + a, 0);
                const lineItems = amounts.map((amount, i) => ({ label: `Item ${i}`, amount }));
                expect(paymentIntentRequestSchema.safeParse({ ...base, total: { currency: "USD", amount: total }, lineItems }).success).toBe(true);
            }),
        );
    });

    it("accepts a clientSecret only if it is 1-256 safe characters", () => {
        const secret = fc.oneof(fc.string({ maxLength: 300 }), fc.stringMatching(/^[A-Za-z0-9_.-]{0,300}$/));
        fc.assert(
            fc.property(secret, (clientSecret) => {
                const expected = /^[A-Za-z0-9_.-]+$/.test(clientSecret) && clientSecret.length <= 256;
                expect(authorizeOptionsSchema.safeParse({ clientSecret }).success).toBe(expected);
            }),
        );
    });

    // T11: whatever the gateway sends, the SDK either accepts it or fails with a GatewayError.
    it("never crashes on arbitrary gateway responses", () => {
        fc.assert(
            fc.property(fc.anything(), (value) => {
                const failsCleanly = (check: () => unknown) => {
                    try {
                        check();
                    } catch (err) {
                        expect(err).toBeInstanceOf(GatewayError);
                        expect((err as GatewayError).code).toBe(ErrorCode.Internal);
                    }
                };
                failsCleanly(() => validateResponse(merchantSessionSchema, value, "session"));
                failsCleanly(() => validateResponse(paymentResponseSchema, value, "payment"));
            }),
        );
    });
});

describe("redaction (T5)", () => {
    const token = fc.stringMatching(/^[A-Za-z0-9]{12,40}$/);
    const text = fc.string({ maxLength: 40 });

    it("removes every credential format from surrounding text", () => {
        fc.assert(
            fc.property(text, token, fc.stringMatching(/^[A-Za-z0-9]{1,12}$/), text, fc.integer({ min: 0, max: 4 }), (before, secret, id, after, form) => {
                const credential = [`Bearer ${secret}`, `pi_${id}_secret_${secret}`, `sk_${secret}`, `sess_${secret}`, `whsec_${secret}`][form]!;
                expect(redactSecrets(`${before} ${credential} ${after}`)).not.toContain(secret);
            }),
        );
    });

    it("is stable: redacting twice changes nothing more", () => {
        fc.assert(
            fc.property(fc.string(), (value) => {
                const once = redactSecrets(value);
                expect(redactSecrets(once)).toBe(once);
            }),
        );
    });
});

describe("transport (T6, T7)", () => {
    const label = fc.stringMatching(/^[a-z0-9]([a-z0-9-]{0,10}[a-z0-9])?$/);
    const host = fc.oneof(
        fc.domain(),
        fc.constantFrom("localhost", "127.0.0.1", "[::1]", "apple.com", "apple-pay-gateway.apple.com"),
        fc.tuple(label, label).map(([a, b]) => `apple-pay-gateway-${a}.apple.com.${b}.example`),
        label.map((a) => `${a}apple-pay-gateway.apple.com`),
        label.map((a) => `apple-pay-gateway-${a}.apple.com`),
        label.map((a) => `cn-apple-pay-gateway-${a}.apple.com`),
    );
    const url = fc.tuple(fc.constantFrom("https", "http", "ftp"), host, fc.option(fc.integer({ min: 1, max: 65535 })), fc.webPath())
        .map(([scheme, h, port, path]) => `${scheme}://${h}${port === null ? "" : `:${port}`}${path}`);

    it("only ever accepts HTTPS Apple hosts as a merchant validation URL", () => {
        fc.assert(
            fc.property(url, (value) => {
                if (isApplePayValidationUrl(value)) {
                    const parsed = new URL(value);
                    expect(parsed.protocol).toBe("https:");
                    expect(parsed.port).toBe("");
                    expect(parsed.hostname.endsWith(".apple.com")).toBe(true);
                }
            }),
        );
    });

    // Apple's hosts use single-hyphen segments (nc-pod1, pr-pod3, cert, sh-pod2). The allowlist
    // deliberately rejects anything looser, such as double hyphens.
    const podName = fc.array(fc.stringMatching(/^[a-z0-9]{1,6}$/), { minLength: 1, maxLength: 3 }).map((parts) => parts.join("-"));

    it("accepts every Apple Pay gateway pod host", () => {
        fc.assert(
            fc.property(podName, fc.boolean(), (pod, china) => {
                const hostName = `${china ? "cn-" : ""}apple-pay-gateway-${pod}.apple.com`;
                expect(isApplePayValidationUrl(`https://${hostName}/paymentservices/startSession`)).toBe(true);
            }),
        );
    });

    it("only ever accepts a base URL that is HTTPS or loopback HTTP", () => {
        fc.assert(
            fc.property(url, (value) => {
                let accepted = true;
                try {
                    assertSecureBaseUrl(value);
                } catch {
                    accepted = false;
                }
                const parsed = new URL(value);
                const secure = parsed.protocol === "https:" || (parsed.protocol === "http:" && isLoopbackHost(parsed.hostname));
                expect(accepted).toBe(secure);
            }),
        );
    });
});

describe("retries (T8)", () => {
    afterEach(() => { vi.useRealTimers(); });

    it("sends one Idempotency-Key on every attempt, however many fail", async () => {
        await fc.assert(
            fc.asyncProperty(fc.integer({ min: 0, max: 3 }), fc.option(fc.uuid()), async (failures, given) => {
                vi.useFakeTimers();
                const keys: string[] = [];
                let calls = 0;
                const fetchImpl = vi.fn((_url: string, init: RequestInit) => {
                    keys.push((init.headers as Record<string, string>)["Idempotency-Key"]!);
                    calls += 1;
                    return calls <= failures
                        ? Promise.reject(new TypeError("connection lost"))
                        : Promise.resolve(new Response("{}", { status: 200 }));
                });
                const client = new HttpClient({ environment: "sandbox", baseUrl: "https://gateway.example.com", maxRetries: 3, fetchImpl: fetchImpl as unknown as typeof fetch });

                const done = client.request({ method: "POST", path: "/v1/payments", ...(given !== null && { idempotencyKey: given }) });
                await vi.runAllTimersAsync();
                await done;

                expect(keys).toHaveLength(failures + 1);
                expect(new Set(keys).size).toBe(1);
                if (given !== null) expect(keys[0]).toBe(given);
                vi.useRealTimers();
            }),
            { numRuns: 40 },
        );
    });
});
