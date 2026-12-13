import { describe, it, expect } from "vitest";
import { moneySchema, lineItemsSchema, paymentIntentRequestSchema, authorizeOptionsSchema } from "../schemas";

describe("moneySchema", () => {
    it("accepts a valid ISO-4217 currency and non-negative integer amount", () => {
        expect(moneySchema.safeParse({ currency: "USD", amount: 4999 }).success).toBe(true);
    });

    it("rejects currencies that are not exactly 3 characters", () => {
        expect(moneySchema.safeParse({ currency: "US", amount: 100 }).success).toBe(false);
        expect(moneySchema.safeParse({ currency: "USDD", amount: 100 }).success).toBe(false);
    });

    it("rejects negative amounts", () => {
        expect(moneySchema.safeParse({ currency: "USD", amount: -1 }).success).toBe(false);
    });

    it("rejects non-integer amounts (money is minor units, no fractions)", () => {
        expect(moneySchema.safeParse({ currency: "USD", amount: 9.99 }).success).toBe(false);
    });
});

describe("lineItemsSchema", () => {
    it("accepts a minimal line item without type", () => {
        expect(lineItemsSchema.safeParse({ label: "T-shirt", amount: 1000 }).success).toBe(true);
    });

    it("accepts both `final` and `pending` types", () => {
        expect(lineItemsSchema.safeParse({ label: "X", amount: 1, type: "final" }).success).toBe(true);
        expect(lineItemsSchema.safeParse({ label: "X", amount: 1, type: "pending" }).success).toBe(true);
    });

    it("rejects labels longer than 120 characters", () => {
        expect(lineItemsSchema.safeParse({ label: "x".repeat(121), amount: 1 }).success).toBe(false);
    });

    it("rejects empty labels", () => {
        expect(lineItemsSchema.safeParse({ label: "", amount: 1 }).success).toBe(false);
    });

    it("rejects unknown type values", () => {
        expect(
            lineItemsSchema.safeParse({ label: "X", amount: 1, type: "authorized" }).success,
        ).toBe(false);
    });
});

describe("paymentIntentRequestSchema", () => {
    const minimal = {
        reference: "ORDER-1",
        total: { currency: "USD", amount: 4999 },
        countryCode: "US",
        origin: "https://shop.example",
    };

    it("accepts a minimal intent", () => {
        expect(paymentIntentRequestSchema.safeParse(minimal).success).toBe(true);
    });

    it("requires an origin", () => {
        const { origin: _origin, ...noOrigin } = minimal;
        expect(paymentIntentRequestSchema.safeParse(noOrigin).success).toBe(false);
    });

    it("rejects a request missing the reference", () => {
        const { reference: _reference, ...noRef } = minimal;
        expect(paymentIntentRequestSchema.safeParse(noRef).success).toBe(false);
    });

    it("rejects references longer than 64 characters", () => {
        expect(paymentIntentRequestSchema.safeParse({ ...minimal, reference: "x".repeat(65) }).success).toBe(false);
    });

    it("rejects a countryCode that is not exactly 2 characters", () => {
        expect(paymentIntentRequestSchema.safeParse({ ...minimal, countryCode: "USA" }).success).toBe(false);
    });

    it("rejects descriptions longer than 280 characters", () => {
        expect(paymentIntentRequestSchema.safeParse({ ...minimal, description: "x".repeat(281) }).success).toBe(false);
    });

    it("preserves metadata", () => {
        const parsed = paymentIntentRequestSchema.safeParse({ ...minimal, metadata: { orderId: "42" } });
        expect(parsed.success && parsed.data.metadata).toEqual({ orderId: "42" });
    });

    it("emits path-scoped error messages for failures", () => {
        const parsed = paymentIntentRequestSchema.safeParse({ ...minimal, total: { currency: "US", amount: -1 } });
        expect(parsed.success).toBe(false);
        if (!parsed.success) {
            const paths = parsed.error.errors.map((e) => e.path.join("."));
            expect(paths).toContain("total.currency");
            expect(paths).toContain("total.amount");
        }
    });
});

describe("authorizeOptionsSchema", () => {
    const minimal = { clientSecret: "pi_1_secret_abc" };

    it("accepts just a clientSecret", () => {
        expect(authorizeOptionsSchema.safeParse(minimal).success).toBe(true);
    });

    it("has no amount: a client-supplied total is stripped", () => {
        const parsed = authorizeOptionsSchema.safeParse({ ...minimal, total: { currency: "USD", amount: 1 } });
        expect(parsed.success).toBe(true);
        expect(parsed.success && "total" in parsed.data).toBe(false);
    });

    it("requires a non-empty clientSecret", () => {
        expect(authorizeOptionsSchema.safeParse({ clientSecret: "" }).success).toBe(false);
        expect(authorizeOptionsSchema.safeParse({}).success).toBe(false);
    });

    it("rejects an idempotencyKey that is not a UUID", () => {
        expect(authorizeOptionsSchema.safeParse({ ...minimal, idempotencyKey: "not-a-uuid" }).success).toBe(false);
    });

    it("accepts a UUID idempotencyKey", () => {
        expect(
            authorizeOptionsSchema.safeParse({ ...minimal, idempotencyKey: "6f8e0b6a-2e57-4d5f-8a5d-6c9b6b1a2f3e" }).success,
        ).toBe(true);
    });

    it("accepts every documented card network and rejects unknown ones", () => {
        const all = ["visa", "mastercard", "amex", "discover", "interac", "jcb", "unionpay", "mada", "elo"];
        expect(authorizeOptionsSchema.safeParse({ ...minimal, supportedNetworks: all }).success).toBe(true);
        expect(authorizeOptionsSchema.safeParse({ ...minimal, supportedNetworks: ["googlepay"] }).success).toBe(false);
    });

    it("keeps supportedCountries and rejects entries that are not 2 characters", () => {
        const parsed = authorizeOptionsSchema.safeParse({ ...minimal, supportedCountries: ["US", "CA"] });
        expect(parsed.success && parsed.data.supportedCountries).toEqual(["US", "CA"]);
        expect(authorizeOptionsSchema.safeParse({ ...minimal, supportedCountries: ["USA"] }).success).toBe(false);
    });

    // validate() strips unknown keys, so a missing schema entry silently drops the field.
    it("keeps requested billing and shipping contact fields", () => {
        const parsed = authorizeOptionsSchema.safeParse({
            ...minimal,
            requiredBillingContactFields: ["postalAddress", "name"],
            requiredShippingContactFields: ["emailAddress", "phoneNumber"],
        });
        expect(parsed.success).toBe(true);
        if (parsed.success) {
            expect(parsed.data.requiredBillingContactFields).toEqual(["postalAddress", "name"]);
            expect(parsed.data.requiredShippingContactFields).toEqual(["emailAddress", "phoneNumber"]);
        }
    });

    it("rejects unknown contact fields", () => {
        expect(authorizeOptionsSchema.safeParse({ ...minimal, requiredBillingContactFields: ["ssn"] }).success).toBe(false);
    });
});

describe("paymentIntentRequestSchema limits", () => {
    const base = { reference: "R", total: { currency: "USD", amount: 1000 }, countryCode: "US", origin: "https://shop.example" };

    it("requires line items to add up to the total", () => {
        expect(paymentIntentRequestSchema.safeParse({ ...base, lineItems: [{ label: "A", amount: 600 }, { label: "B", amount: 400 }] }).success).toBe(true);
        const parsed = paymentIntentRequestSchema.safeParse({ ...base, lineItems: [{ label: "A", amount: 1 }] });
        expect(parsed.success).toBe(false);
        if (!parsed.success) expect(parsed.error.errors[0]!.path).toEqual(["lineItems"]);
    });

    it("limits metadata keys and sizes", () => {
        const many = Object.fromEntries(Array.from({ length: 21 }, (_, i) => [`k${i}`, "v"]));
        expect(paymentIntentRequestSchema.safeParse({ ...base, metadata: many }).success).toBe(false);
        expect(paymentIntentRequestSchema.safeParse({ ...base, metadata: { ["k".repeat(41)]: "v" } }).success).toBe(false);
        expect(paymentIntentRequestSchema.safeParse({ ...base, metadata: { k: "v".repeat(501) } }).success).toBe(false);
        expect(paymentIntentRequestSchema.safeParse({ ...base, metadata: { orderId: "42" } }).success).toBe(true);
    });

    it("limits the number of line items", () => {
        const items = Array.from({ length: 51 }, () => ({ label: "x", amount: 0 }));
        expect(paymentIntentRequestSchema.safeParse({ ...base, total: { currency: "USD", amount: 0 }, lineItems: items }).success).toBe(false);
    });

    it("requires upper-case ISO codes", () => {
        expect(paymentIntentRequestSchema.safeParse({ ...base, countryCode: "us" }).success).toBe(false);
        expect(paymentIntentRequestSchema.safeParse({ ...base, total: { currency: "usd", amount: 1 } }).success).toBe(false);
    });
});
