import { afterEach, describe, expect, it } from "vitest";
import { assertSecureBaseUrl, isApplePayValidationUrl } from "../transport";
import { HttpClient } from "../http/client";

describe("assertSecureBaseUrl", () => {
    const g = globalThis as { location?: unknown };
    afterEach(() => { delete g.location; });

    it.each(["https://gateway.example.com", "https://gateway.example.com/sdk/applepay", "http://localhost:4010", "http://127.0.0.1:4010", "http://[::1]:4010"])(
        "allows %s",
        (url) => { expect(() => { assertSecureBaseUrl(url); }).not.toThrow(); },
    );

    // T6: credentials never travel over plain HTTP or to a malformed URL.
    it.each([
        ["http://gateway.example.com", "HTTPS"],
        ["http://localhost.evil.example", "HTTPS"],
        ["ftp://gateway.example.com", "HTTPS"],
        ["gateway.example.com", "valid URL"],
        ["https://user:pass@gateway.example.com", "credentials"],
        ["//gateway.example.com", "valid URL"],
    ])("rejects %s", (url, message) => {
        expect(() => { assertSecureBaseUrl(url); }).toThrow(message);
    });

    it("allows a relative path only on an HTTPS or loopback page", () => {
        expect(() => { assertSecureBaseUrl("/sdk/applepay"); }).toThrow("HTTPS page");
        g.location = { protocol: "http:", hostname: "shop.example" };
        expect(() => { assertSecureBaseUrl("/sdk/applepay"); }).toThrow("HTTPS page");
        g.location = { protocol: "https:", hostname: "shop.example" };
        expect(() => { assertSecureBaseUrl("/sdk/applepay"); }).not.toThrow();
        g.location = { protocol: "http:", hostname: "localhost" };
        expect(() => { assertSecureBaseUrl("/sdk/applepay"); }).not.toThrow();
    });

    it("is enforced by HttpClient before any request", () => {
        expect(() => new HttpClient({ environment: "sandbox", baseUrl: "http://gateway.example.com" })).toThrow("HTTPS");
    });
});

describe("isApplePayValidationUrl", () => {
    it.each([
        "https://apple-pay-gateway.apple.com/paymentservices/startSession",
        "https://apple-pay-gateway-nc-pod3.apple.com/paymentservices/startSession",
        "https://apple-pay-gateway-cert.apple.com/paymentservices/startSession",
        "https://cn-apple-pay-gateway.apple.com/paymentservices/paymentSession",
        "https://cn-apple-pay-gateway-sh-pod2.apple.com/paymentservices/startSession",
    ])("accepts %s", (url) => { expect(isApplePayValidationUrl(url)).toBe(true); });

    // T7: anything else could point the gateway's merchant certificate at another host.
    it.each([
        "http://apple-pay-gateway.apple.com/paymentservices/startSession",
        "https://apple-pay-gateway.apple.com.evil.example/x",
        "https://evil-apple-pay-gateway.apple.com/x",
        "https://apple.com/x",
        "https://169.254.169.254/latest/meta-data",
        "https://localhost/internal",
        "https://user@apple-pay-gateway.apple.com/x",
        "https://apple-pay-gateway.apple.com:8443/x",
        "not a url",
    ])("rejects %s", (url) => { expect(isApplePayValidationUrl(url)).toBe(false); });
});
