import { createHmac, timingSafeEqual } from "node:crypto";
import type { WebhookEvent } from "@sudoblessed/gateway-pay-core";

/** Name of the header that carries the webhook signature, before the prefix is applied. */
export const WEBHOOK_SIGNATURE_HEADER = "Signature";

export const DEFAULT_WEBHOOK_TOLERANCE_SECONDS = 300;

export class WebhookVerificationError extends Error {
    constructor(message: string) {
        super(message);
        this.name = "WebhookVerificationError";
    }
}

function hmac(secret: string, timestamp: number, payload: string): string {
    return createHmac("sha256", secret).update(`${timestamp}.${payload}`).digest("hex");
}

/**
 * Builds the signature header value for a raw webhook body: `t=<unix seconds>,v1=<hex HMAC-SHA256>`.
 * The HMAC covers the timestamp and the exact body bytes, so neither can be changed or replayed later.
 */
export function signWebhookPayload(secret: string, payload: string, timestamp: number): string {
    return `t=${timestamp},v1=${hmac(secret, timestamp, payload)}`;
}

export interface VerifyWebhookOptions {
    /** Maximum age of the signature. Defaults to 300 seconds. */
    toleranceSeconds?: number;
    /** Current time in milliseconds, for tests. */
    now?: () => number;
}

/**
 * Checks a webhook's signature and age, then returns the parsed event.
 * Pass the raw request body exactly as received: re-serialised JSON will not match.
 * Throws WebhookVerificationError if anything is wrong.
 */
export function verifyWebhook<T = unknown>(
    rawBody: string,
    signatureHeader: string | null | undefined,
    secret: string,
    options: VerifyWebhookOptions = {},
): WebhookEvent<T> {
    if (!secret) throw new WebhookVerificationError("Webhook secret is not configured");
    if (!signatureHeader) throw new WebhookVerificationError("Missing signature header");

    const parts = new Map<string, string[]>();
    for (const piece of signatureHeader.split(",")) {
        const [key, ...rest] = piece.trim().split("=");
        if (!key || rest.length === 0) continue;
        parts.set(key, [...(parts.get(key) ?? []), rest.join("=")]);
    }

    const timestamp = Number(parts.get("t")?.[0]);
    const signatures = parts.get("v1") ?? [];
    if (!Number.isInteger(timestamp) || signatures.length === 0) {
        throw new WebhookVerificationError("Malformed signature header");
    }

    const tolerance = options.toleranceSeconds ?? DEFAULT_WEBHOOK_TOLERANCE_SECONDS;
    const nowSeconds = Math.floor((options.now ?? Date.now)() / 1000);
    if (Math.abs(nowSeconds - timestamp) > tolerance) {
        throw new WebhookVerificationError("Signature timestamp is outside the tolerance window");
    }

    const expected = Buffer.from(hmac(secret, timestamp, rawBody), "hex");
    const matches = signatures.some((candidate) => {
        const given = Buffer.from(candidate, "hex");
        return given.length === expected.length && timingSafeEqual(given, expected);
    });
    if (!matches) throw new WebhookVerificationError("Signature does not match");

    try {
        return JSON.parse(rawBody) as WebhookEvent<T>;
    } catch {
        throw new WebhookVerificationError("Body is not valid JSON");
    }
}
