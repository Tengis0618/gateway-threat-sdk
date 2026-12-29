// Fake Apple Pay tokens. They have the real token's shape, so SDK parsers handle them,
// but carry a marker the mock checks. The mock never decrypts or accepts a real token.
// This module is browser-safe: the simulator uses it too.
import type { ApplePayToken } from "@sudoblessed/gateway-pay-core";

export const MOCK_TOKEN_SIGNATURE = "MOCK_SIGNATURE_NOT_A_REAL_TOKEN";
const MOCK_MARKER = "gateway-pay-mock";

export type MockOutcome = "approve" | "decline" | "fail" | "pending";

export interface MockTokenOptions {
    amount: number;
    currency: string;
    outcome?: MockOutcome;
    transactionId?: string;
}

export interface MockTokenData {
    marker: typeof MOCK_MARKER;
    amount: number;
    currency: string;
    outcome: MockOutcome;
}

export function createMockToken(options: MockTokenOptions): ApplePayToken {
    const transactionId = options.transactionId ?? crypto.randomUUID().replace(/-/g, "");
    const data: MockTokenData = {
        marker: MOCK_MARKER,
        amount: options.amount,
        currency: options.currency,
        outcome: options.outcome ?? "approve",
    };
    return {
        paymentData: {
            version: "EC_v1",
            data: btoa(JSON.stringify(data)),
            signature: MOCK_TOKEN_SIGNATURE,
            header: {
                ephemeralPublicKey: "MOCK_EPHEMERAL_PUBLIC_KEY",
                publicKeyHash: "MOCK_PUBLIC_KEY_HASH",
                transactionId,
            },
        },
        paymentMethod: { displayName: "Mock Visa 0000", network: "Visa", type: "credit" },
        transactionIdentifier: transactionId,
    };
}

/** Returns the token's mock data, or a reason it isn't a usable mock token. */
export function readMockToken(token: unknown): { ok: true; data: MockTokenData; transactionId: string } | { ok: false; reason: string } {
    // Untrusted input: any level may be missing, whatever the type says.
    type Untrusted = { paymentData?: Partial<Omit<ApplePayToken["paymentData"], "header">> & { header?: Partial<ApplePayToken["paymentData"]["header"]> } };
    const paymentData = (token as Untrusted | undefined)?.paymentData;
    if (!paymentData || paymentData.signature !== MOCK_TOKEN_SIGNATURE) {
        return { ok: false, reason: "Only mock tokens are accepted; real Apple Pay tokens are never processed" };
    }
    const transactionId = paymentData.header?.transactionId;
    if (!transactionId) return { ok: false, reason: "Token has no transaction ID" };
    try {
        const data = JSON.parse(atob(paymentData.data ?? "")) as Partial<MockTokenData>;
        const outcomes: MockOutcome[] = ["approve", "decline", "fail", "pending"];
        if (
            data.marker !== MOCK_MARKER ||
            !Number.isInteger(data.amount) ||
            typeof data.currency !== "string" ||
            !outcomes.includes(data.outcome as MockOutcome)
        ) {
            return { ok: false, reason: "Token data is not valid mock data" };
        }
        return { ok: true, data: data as MockTokenData, transactionId };
    } catch {
        return { ok: false, reason: "Token data is not valid mock data" };
    }
}
