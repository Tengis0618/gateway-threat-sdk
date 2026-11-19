/// <reference types="applepayjs" />
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ErrorCode, GatewayError } from "@gateway/pay-core";

// Hoist the canMakePayments mock so both the mock factory and the tests
// reference the same vi.fn() instance.
const { canMakePaymentsFn } = vi.hoisted(() => ({ canMakePaymentsFn: vi.fn() }));

vi.mock("../applepay/canMakePayments", () => ({
    canMakeApplePayments: () => canMakePaymentsFn(),
}));

// Import after the mock is registered.
import { GatewayPay, PreparedPayment } from "../GatewayPay";

/**
 * Test double for `ApplePaySession`. Captures the callbacks the SDK assigns and
 * exposes trigger* helpers so tests can drive the flow deterministically.
 */
class MockApplePaySession {
    static readonly STATUS_SUCCESS = 0;
    static readonly STATUS_FAILURE = 1;

    onvalidatemerchant?: (event: { validationURL: string }) => void;
    onpaymentauthorized?: (event: { payment: { token: unknown } }) => void;
    oncancel?: () => void;

    begin = vi.fn();
    abort = vi.fn();
    completeMerchantValidation = vi.fn();
    completePayment = vi.fn();

    constructor(
        readonly version: number,
        readonly request: ApplePayJS.ApplePayPaymentRequest,
    ) {}

    triggerValidateMerchant(validationURL = "https://apple-pay-gateway.apple.com/paymentservices/startSession") {
        this.onvalidatemerchant?.({ validationURL });
    }

    triggerPaymentAuthorized(token: unknown = { paymentData: "opaque" }) {
        this.onpaymentauthorized?.({ payment: { token } });
    }

    triggerCancel() {
        this.oncancel?.();
    }
}

let currentSession: MockApplePaySession | undefined;

function installMockApplePaySession() {
    currentSession = undefined;
    const proxy = new Proxy(MockApplePaySession, {
        construct(target, args: [number, ApplePayJS.ApplePayPaymentRequest]) {
            const inst = new (target as typeof MockApplePaySession)(...args);
            currentSession = inst;
            return inst;
        },
    });
    (window as unknown as { ApplePaySession: unknown }).ApplePaySession = proxy;
}

const clientSecret = "pi_1_secret_abc";

const sessionBody = {
    sessionToken: "st_private_value",
    appleMerchantId: "merchant.com.example.pay",
    displayName: "Gateway",
    supportedNetworks: ["visa", "mastercard"],
    merchantCapabilities: ["supports3DS"],
    expiresAt: "2099-01-01T00:15:00Z",
    environment: "sandbox",
    intent: {
        id: "pi_1",
        reference: "ORDER-1",
        total: { currency: "USD", amount: 4999 },
        lineItems: [{ label: "Coffee", amount: 4999 }],
        countryCode: "US",
    },
};

const merchantValidation = { merchantSession: JSON.stringify({ signed: "blob" }) };

const paymentResponse = {
    id: "pay_1",
    intentId: "pi_1",
    status: "AUTHORIZED",
    reference: "ORDER-1",
    total: { currency: "USD", amount: 4999 },
    createdAt: "2026-08-07T00:00:01Z",
    environment: "sandbox",
};

function jsonResponse(body: unknown, status = 200): Response {
    return new Response(JSON.stringify(body), {
        status,
        headers: { "Content-Type": "application/json" },
    });
}

/** A fetch that answers each call with the next body, creating a fresh Response every time. */
function replies(...bodies: Array<[unknown, number?]>) {
    const queue = [...bodies];
    return vi.fn(() => {
        const next = queue.shift();
        if (!next) return Promise.reject(new Error("unexpected request"));
        return Promise.resolve(jsonResponse(next[0], next[1]));
    });
}

function sdkWith(fetchImpl: ReturnType<typeof vi.fn>) {
    return new GatewayPay({
        environment: "sandbox",
        baseUrl: "https://gateway.example.com",
        domainName: "shop.example",
        fetch: fetchImpl as unknown as typeof fetch,
    });
}

function headersOf(call: unknown[]): Record<string, string> {
    return (call[1] as RequestInit).headers as Record<string, string>;
}

/** Drives the sheet through validation and authorisation. */
async function authorizeThroughSheet() {
    await vi.waitFor(() => expect(currentSession!.begin).toHaveBeenCalled());
    currentSession!.triggerValidateMerchant();
    await vi.waitFor(() => expect(currentSession!.completeMerchantValidation).toHaveBeenCalled());
    currentSession!.triggerPaymentAuthorized();
}

describe("GatewayPay (web)", () => {
    beforeEach(() => {
        canMakePaymentsFn.mockReturnValue(true);
        installMockApplePaySession();
    });

    afterEach(() => {
        delete (window as unknown as { ApplePaySession?: unknown }).ApplePaySession;
        vi.restoreAllMocks();
    });

    describe("preparePayment", () => {
        it("exchanges the clientSecret for a session", async () => {
            const fetchImpl = replies([sessionBody]);
            const prepared = await sdkWith(fetchImpl).preparePayment({ clientSecret });

            expect(prepared.intent.total).toEqual({ currency: "USD", amount: 4999 });
            const [url] = fetchImpl.mock.calls[0] as unknown as [string];
            expect(new URL(url).pathname).toBe("/v1/session");
            expect(headersOf(fetchImpl.mock.calls[0]!).Authorization).toBe(`Bearer ${clientSecret}`);
        });

        it("rejects invalid options before any network call", async () => {
            const fetchImpl = replies();
            await expect(sdkWith(fetchImpl).preparePayment({ clientSecret: "" })).rejects.toBeInstanceOf(GatewayError);
            expect(fetchImpl).not.toHaveBeenCalled();
        });

        // T2: the session token is a credential, so it must not leak through serialisation.
        it("keeps the session token out of JSON and enumerable properties", async () => {
            const prepared = await sdkWith(replies([sessionBody])).preparePayment({ clientSecret });
            expect(JSON.stringify(prepared)).not.toContain("st_private_value");
            expect(Object.values(prepared).join(" ")).not.toContain("st_private_value");
        });
    });

    describe("authorize", () => {
        it("opens the Apple Pay sheet synchronously, as Safari requires", async () => {
            const sdk = sdkWith(replies([sessionBody]));
            const prepared = await sdk.preparePayment({ clientSecret });

            const promise = sdk.authorize(prepared);
            // No await between the call and the check: the session already exists.
            expect(currentSession).toBeDefined();
            currentSession!.triggerCancel();
            await expect(promise).rejects.toMatchObject({ code: ErrorCode.UserCancelled });
        });

        // T1: the amount shown and charged comes from the gateway's intent, not the client.
        it("builds the sheet from the intent's amount and items", async () => {
            const sdk = sdkWith(replies([sessionBody]));
            const prepared = await sdk.preparePayment({
                clientSecret,
                total: { currency: "USD", amount: 1 },
            } as unknown as Parameters<typeof sdk.preparePayment>[0]);

            const promise = sdk.authorize(prepared);
            expect(currentSession!.request.total.amount).toBe("49.99");
            expect(currentSession!.request.currencyCode).toBe("USD");
            expect(currentSession!.request.lineItems).toEqual([{ label: "Coffee", amount: "49.99", type: "final" }]);
            currentSession!.triggerCancel();
            await promise.catch(() => {});
        });

        it("runs session → validate-merchant → payments with the session token", async () => {
            const fetchImpl = replies([sessionBody], [merchantValidation], [paymentResponse]);
            const sdk = sdkWith(fetchImpl);
            const prepared = await sdk.preparePayment({ clientSecret });

            const promise = sdk.authorize(prepared);
            await authorizeThroughSheet();
            await vi.waitFor(() =>
                expect(currentSession!.completePayment).toHaveBeenCalledWith({ status: MockApplePaySession.STATUS_SUCCESS }),
            );

            await expect(promise).resolves.toEqual(paymentResponse);
            const paths = fetchImpl.mock.calls.map((c) => new URL((c as unknown as [string])[0]).pathname);
            expect(paths).toEqual(["/v1/session", "/v1/validate-merchant", "/v1/payments"]);
            expect(headersOf(fetchImpl.mock.calls[1]!).Authorization).toBe("Bearer st_private_value");
            expect(headersOf(fetchImpl.mock.calls[2]!).Authorization).toBe("Bearer st_private_value");

            // T1: the payment body carries only the token, never an amount.
            const body = JSON.parse((fetchImpl.mock.calls[2] as unknown as [string, RequestInit])[1].body as string);
            expect(Object.keys(body)).toEqual(["token"]);
        });

        it("throws ApplePayUnavailable when Apple Pay is unavailable", async () => {
            const sdk = sdkWith(replies([sessionBody]));
            const prepared = await sdk.preparePayment({ clientSecret });
            canMakePaymentsFn.mockReturnValue(false);

            await expect(sdk.authorize(prepared)).rejects.toMatchObject({ code: ErrorCode.ApplePayUnavailable });
        });

        it("rejects with UserCancelled when the sheet is dismissed", async () => {
            const sdk = sdkWith(replies([sessionBody]));
            const promise = sdk.authorize(await sdk.preparePayment({ clientSecret }));
            currentSession!.triggerCancel();
            await expect(promise).rejects.toMatchObject({ code: ErrorCode.UserCancelled });
        });

        it("aborts the session when merchant validation fails", async () => {
            const sdk = sdkWith(replies([sessionBody], [{ message: "invalid domain" }, 422]));
            const promise = sdk.authorize(await sdk.preparePayment({ clientSecret }));
            currentSession!.triggerValidateMerchant();

            await expect(promise).rejects.toMatchObject({ code: ErrorCode.ValidationFailed });
            expect(currentSession!.abort).toHaveBeenCalled();
        });

        it("completes the payment with FAILURE when authorisation errors on the backend", async () => {
            const sdk = sdkWith(replies([sessionBody], [merchantValidation], [{ message: "declined" }, 402]));
            const promise = sdk.authorize(await sdk.preparePayment({ clientSecret }));
            await authorizeThroughSheet();

            await expect(promise).rejects.toMatchObject({ code: ErrorCode.Declined });
            expect(currentSession!.completePayment).toHaveBeenCalledWith({ status: MockApplePaySession.STATUS_FAILURE });
        });

        // T4: an HTTP 200 that isn't a successful payment must never show sheet success.
        it.each(["DECLINED", "FAILED", "PENDING"] as const)(
            "completes the sheet with FAILURE but resolves the %s response",
            async (status) => {
                const body = { ...paymentResponse, status };
                const sdk = sdkWith(replies([sessionBody], [merchantValidation], [body]));
                const promise = sdk.authorize(await sdk.preparePayment({ clientSecret }));
                await authorizeThroughSheet();

                await expect(promise).resolves.toEqual(body);
                expect(currentSession!.completePayment).toHaveBeenCalledWith({ status: MockApplePaySession.STATUS_FAILURE });
            },
        );

        // T12: a second authorize() while one is running must not replace the first.
        it("rejects a second authorize() while one is in progress", async () => {
            const sdk = sdkWith(replies([sessionBody], [sessionBody]));
            const first = sdk.authorize(await sdk.preparePayment({ clientSecret }));
            const firstSession = currentSession!;
            const other = await sdk.preparePayment({ clientSecret });

            await expect(sdk.authorize(other)).rejects.toMatchObject({ code: ErrorCode.PaymentInProgress });
            expect(currentSession).toBe(firstSession);

            firstSession.triggerCancel();
            await expect(first).rejects.toMatchObject({ code: ErrorCode.UserCancelled });

            // The flow is released once the first payment ends.
            const second = sdk.authorize(other);
            currentSession!.triggerCancel();
            await expect(second).rejects.toMatchObject({ code: ErrorCode.UserCancelled });
        });

        it("refuses to reuse a prepared payment", async () => {
            const sdk = sdkWith(replies([sessionBody]));
            const prepared = await sdk.preparePayment({ clientSecret });
            const first = sdk.authorize(prepared);
            currentSession!.triggerCancel();
            await first.catch(() => {});

            await expect(sdk.authorize(prepared)).rejects.toMatchObject({ code: ErrorCode.Conflict });
        });

        // T5: nothing the SDK handles may reach the console.
        it("writes nothing to the console during a payment", async () => {
            const spies = (["log", "info", "debug", "warn", "error"] as const).map((m) =>
                vi.spyOn(console, m).mockImplementation(() => {}),
            );
            const sdk = sdkWith(replies([sessionBody], [merchantValidation], [paymentResponse]));
            const promise = sdk.authorize(await sdk.preparePayment({ clientSecret }));
            await authorizeThroughSheet();
            await promise;

            for (const spy of spies) expect(spy).not.toHaveBeenCalled();
        });
    });

    it("exports PreparedPayment for type checks", () => {
        expect(typeof PreparedPayment).toBe("function");
    });

    // T11: responses that don't match the contract fail closed.
    describe("response validation", () => {
        it("rejects a malformed session", async () => {
            const { intent: _intent, ...noIntent } = sessionBody;
            await expect(sdkWith(replies([noIntent])).preparePayment({ clientSecret })).rejects.toMatchObject({
                code: ErrorCode.Internal,
            });
        });

        it("rejects a session from a gateway in the other environment", async () => {
            const prod = { ...sessionBody, environment: "production" };
            await expect(sdkWith(replies([prod])).preparePayment({ clientSecret })).rejects.toMatchObject({
                code: ErrorCode.ValidationFailed,
            });
        });

        it("fails the sheet on a malformed payment response", async () => {
            const sdk = sdkWith(replies([sessionBody], [merchantValidation], [{ ...paymentResponse, status: "MAYBE" }]));
            const promise = sdk.authorize(await sdk.preparePayment({ clientSecret }));
            await authorizeThroughSheet();
            await expect(promise).rejects.toMatchObject({ code: ErrorCode.Internal });
            expect(currentSession!.completePayment).toHaveBeenCalledWith({ status: MockApplePaySession.STATUS_FAILURE });
        });

        it("fails the sheet when the payment belongs to another intent", async () => {
            const sdk = sdkWith(replies([sessionBody], [merchantValidation], [{ ...paymentResponse, intentId: "pi_other" }]));
            const promise = sdk.authorize(await sdk.preparePayment({ clientSecret }));
            await authorizeThroughSheet();
            await expect(promise).rejects.toMatchObject({ code: ErrorCode.Internal });
            expect(currentSession!.completePayment).toHaveBeenCalledWith({ status: MockApplePaySession.STATUS_FAILURE });
        });

        it("aborts on a malformed merchant validation response", async () => {
            const sdk = sdkWith(replies([sessionBody], [{ merchantSession: "" }]));
            const promise = sdk.authorize(await sdk.preparePayment({ clientSecret }));
            currentSession!.triggerValidateMerchant();
            await expect(promise).rejects.toMatchObject({ code: ErrorCode.Internal });
            expect(currentSession!.abort).toHaveBeenCalled();
        });
    });

    it("formats amounts with the currency's own decimal places", async () => {
        const jpy = { ...sessionBody, intent: { ...sessionBody.intent, total: { currency: "JPY", amount: 500 }, lineItems: [{ label: "Tea", amount: 500 }] } };
        const sdk = sdkWith(replies([jpy]));
        const promise = sdk.authorize(await sdk.preparePayment({ clientSecret }));
        expect(currentSession!.request.total.amount).toBe("500");
        expect(currentSession!.request.lineItems![0]!.amount).toBe("500");
        currentSession!.triggerCancel();
        await promise.catch(() => {});
    });

    // Token handling: an expired session is never used.
    describe("session expiry", () => {
        const expiring = { ...sessionBody, expiresAt: "2026-11-20T10:10:00.000Z" };
        const start = Date.parse("2026-11-20T10:00:00.000Z");

        function sdkAt(clock: { now: number }, fetchImpl: ReturnType<typeof vi.fn>) {
            return new GatewayPay({
                environment: "sandbox",
                baseUrl: "https://gateway.example.com",
                domainName: "shop.example",
                fetch: fetchImpl as unknown as typeof fetch,
                now: () => clock.now,
            });
        }

        it("refuses to open the sheet for an expired prepared payment", async () => {
            const clock = { now: start };
            const sdk = sdkAt(clock, replies([expiring]));
            const prepared = await sdk.preparePayment({ clientSecret });
            clock.now = start + 10 * 60_000;

            await expect(sdk.authorize(prepared)).rejects.toMatchObject({ code: ErrorCode.SessionExpired });
            expect(currentSession).toBeUndefined();
        });

        it("fails the sheet without sending an expired session", async () => {
            const clock = { now: start };
            const fetchImpl = replies([expiring], [merchantValidation]);
            const sdk = sdkAt(clock, fetchImpl);
            const promise = sdk.authorize(await sdk.preparePayment({ clientSecret }));
            currentSession!.triggerValidateMerchant();
            await vi.waitFor(() => expect(currentSession!.completeMerchantValidation).toHaveBeenCalled());

            clock.now = start + 11 * 60_000;
            currentSession!.triggerPaymentAuthorized();

            await expect(promise).rejects.toMatchObject({ code: ErrorCode.SessionExpired });
            expect(currentSession!.completePayment).toHaveBeenCalledWith({ status: MockApplePaySession.STATUS_FAILURE });
            expect(fetchImpl).toHaveBeenCalledTimes(2);
        });
    });

    // T8: a payment whose response was lost resolves to the real result, not a guess.
    describe("lost connections", () => {
        const lost = () => Promise.reject(new TypeError("connection lost"));

        function scripted(steps: Array<() => Promise<Response>>) {
            const queue = [...steps];
            return vi.fn(() => (queue.shift() ?? (() => Promise.reject(new Error("unexpected request"))))());
        }
        const ok = (body: unknown, status = 200) => () => Promise.resolve(jsonResponse(body, status));

        it("uses the gateway's record when every attempt lost its response", async () => {
            const fetchImpl = scripted([ok(sessionBody), ok(merchantValidation), lost, lost, lost, ok(paymentResponse)]);
            const sdk = sdkWith(fetchImpl);
            const promise = sdk.authorize(await sdk.preparePayment({ clientSecret }));
            await authorizeThroughSheet();

            await expect(promise).resolves.toEqual(paymentResponse);
            const last = fetchImpl.mock.calls.at(-1) as unknown as [string, RequestInit];
            expect(new URL(last[0]).pathname).toBe("/v1/session/payment");
            expect(last[1].method).toBe("GET");

            // Every payment attempt carried the same key.
            const keys = fetchImpl.mock.calls.slice(2, 5).map((c) => headersOf(c as unknown[])["Idempotency-Key"]);
            expect(new Set(keys).size).toBe(1);
        }, 10_000);

        it("reports the original error when the gateway has no payment", async () => {
            const fetchImpl = scripted([ok(sessionBody), ok(merchantValidation), lost, lost, lost, ok({ message: "none" }, 404)]);
            const sdk = sdkWith(fetchImpl);
            const promise = sdk.authorize(await sdk.preparePayment({ clientSecret }));
            await authorizeThroughSheet();

            await expect(promise).rejects.toMatchObject({ code: ErrorCode.NetworkError });
            expect(currentSession!.completePayment).toHaveBeenCalledWith({ status: MockApplePaySession.STATUS_FAILURE });
        }, 10_000);

        it("reports an unknown outcome when the lookup also fails", async () => {
            const fetchImpl = scripted([ok(sessionBody), ok(merchantValidation), lost, lost, lost, lost, lost, lost]);
            const sdk = sdkWith(fetchImpl);
            const promise = sdk.authorize(await sdk.preparePayment({ clientSecret }));
            await authorizeThroughSheet();

            await expect(promise).rejects.toMatchObject({ code: ErrorCode.StatusUnknown });
        }, 15_000);
    });

    // T6, T7: transport checks.
    describe("transport", () => {
        it("refuses a plain-HTTP gateway before any request", () => {
            expect(() => new GatewayPay({ environment: "sandbox", baseUrl: "http://gateway.example.com" })).toThrow("HTTPS");
        });

        it("refuses a merchant validation URL that isn't an Apple Pay host", async () => {
            const fetchImpl = replies([sessionBody]);
            const sdk = sdkWith(fetchImpl);
            const promise = sdk.authorize(await sdk.preparePayment({ clientSecret }));
            currentSession!.triggerValidateMerchant("https://169.254.169.254/latest/meta-data");

            await expect(promise).rejects.toMatchObject({ code: ErrorCode.ValidationFailed });
            expect(currentSession!.abort).toHaveBeenCalled();
            expect(fetchImpl).toHaveBeenCalledTimes(1);
        });
    });
});
