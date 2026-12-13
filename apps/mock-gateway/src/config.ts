import { randomBytes } from "node:crypto";

export interface MockMerchant {
    id: string;
    /** Server-to-server credential. In a real gateway this would be hashed at rest. */
    secretKey: string;
    webhookSecret: string;
    /** Where signed webhooks are POSTed. Omit to only record them. */
    webhookUrl?: string;
    displayName: string;
    appleMerchantId: string;
    /** Domains verified with Apple for this merchant. */
    domains: string[];
    /** Origins allowed to call the client endpoints, e.g. https://shop.example. */
    allowedOrigins: string[];
}

export function randomToken(bytes = 24): string {
    return randomBytes(bytes).toString("base64url");
}

export function newId(prefix: string): string {
    return `${prefix}_${randomToken(12)}`;
}

/** A merchant with fresh random credentials, for tests and local demos. */
export function createTestMerchant(overrides: Partial<MockMerchant> = {}): MockMerchant {
    return {
        id: newId("mer"),
        secretKey: `sk_mock_${randomToken()}`,
        webhookSecret: `whsec_mock_${randomToken()}`,
        displayName: "Demo Shop",
        appleMerchantId: "merchant.com.example.pay",
        domains: ["localhost", "shop.example"],
        allowedOrigins: ["https://localhost:5173", "https://shop.example"],
        ...overrides,
    };
}
