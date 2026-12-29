import { Hono, type Context } from "hono";
import { bodyLimit } from "hono/body-limit";
import { cors } from "hono/cors";
import { createMiddleware } from "hono/factory";
import { createHash } from "node:crypto";
import {
    paymentIntentRequestSchema,
    isApplePayValidationUrl,
    type CreatedPaymentIntent,
    type Environment,
    type MerchantSession,
    type PaymentIntent,
    type PaymentIntentStatus,
    type PaymentResponse,
    type PaymentStatus,
    type WebhookEvent,
} from "@sudoblessed/gateway-pay-core";
import { signWebhookPayload } from "@sudoblessed/gateway-pay-server";
import { newId, randomToken, type MockMerchant } from "./config";
import { readMockToken, type MockOutcome } from "./tokens";

export interface MockGatewayOptions {
    merchants: MockMerchant[];
    /** Serve every route under this prefix, e.g. /sdk/applepay. */
    basePath?: string;
    environment?: Environment;
    /** Prefix for the SDK identification and webhook signature headers. */
    headerPrefix?: string;
    /** Current time in milliseconds. Tests replace it to move the clock. */
    now?: () => number;
    /** How long a clientSecret can be exchanged for a session. G3 requires 15 minutes or less. */
    intentTtlMs?: number;
    /** How long a session token lives. */
    sessionTtlMs?: number;
    /** Send HSTS. Set when the mock serves TLS. */
    hsts?: boolean;
    /** Requests allowed per credential (or client address) per minute. */
    rateLimitPerMinute?: number;
    /** Delivers a signed webhook. Defaults to POSTing to the merchant's webhookUrl. */
    deliverWebhook?: (url: string, body: string, headers: Record<string, string>) => Promise<void>;
}

export interface RecordedWebhook {
    merchantId: string;
    body: string;
    headers: Record<string, string>;
    event: WebhookEvent<PaymentResponse>;
}

interface IntentRecord {
    intent: PaymentIntent;
    merchantId: string;
    clientSecret: string;
    clientSecretUsed: boolean;
}

interface SessionRecord {
    token: string;
    intentId: string;
    merchantId: string;
    origin: string | undefined;
    expiresAt: number;
}

interface PaymentRecord {
    payment: PaymentResponse;
    merchantId: string;
    sessionToken: string;
}

interface IdempotencyRecord {
    requestHash: string;
    /** Unset while the first request with this key is still running. */
    response?: { status: number; body: string };
}

export interface MockGatewayStore {
    intents: Map<string, IntentRecord>;
    clientSecrets: Map<string, string>;
    sessions: Map<string, SessionRecord>;
    payments: Map<string, PaymentRecord>;
    webhooks: RecordedWebhook[];
    /** Keyed by route, credential and Idempotency-Key. */
    idempotency: Map<string, IdempotencyRecord>;
    /** Session token → payment ID. A session pays once. */
    paymentsBySession: Map<string, string>;
    /** Apple Pay transaction IDs already accepted. */
    transactionIds: Set<string>;
}

type Env = { Variables: { requestId: string } };

const OUTCOME_STATUS: Record<MockOutcome, PaymentStatus> = {
    approve: "AUTHORIZED",
    decline: "DECLINED",
    fail: "FAILED",
    pending: "PENDING",
};

const INTENT_STATUS: Record<PaymentStatus, PaymentIntentStatus> = {
    AUTHORIZED: "succeeded",
    CAPTURED: "succeeded",
    PENDING: "processing",
    DECLINED: "failed",
    FAILED: "failed",
};

export function createMockGateway(options: MockGatewayOptions) {
    const now = options.now ?? Date.now;
    const environment = options.environment ?? "sandbox";
    const headerPrefix = options.headerPrefix ?? "X-Pay";
    const intentTtlMs = options.intentTtlMs ?? 15 * 60_000;
    const sessionTtlMs = options.sessionTtlMs ?? 10 * 60_000;
    const merchants = new Map(options.merchants.map((m) => [m.id, m]));
    const bySecretKey = new Map(options.merchants.map((m) => [m.secretKey, m]));
    const deliver =
        options.deliverWebhook ??
        (async (url: string, body: string, headers: Record<string, string>) => {
            await fetch(url, { method: "POST", body, headers });
        });

    const store: MockGatewayStore = {
        intents: new Map(),
        clientSecrets: new Map(),
        sessions: new Map(),
        payments: new Map(),
        webhooks: [],
        idempotency: new Map(),
        paymentsBySession: new Map(),
        transactionIds: new Set(),
    };

    const app = new Hono<Env>().basePath(options.basePath ?? "/");

    // G26: every response carries a request ID.
    app.use("*", createMiddleware<Env>(async (c, next) => {
        const requestId = newId("req");
        c.set("requestId", requestId);
        await next();
        c.header("X-Request-Id", requestId);
    }));

    // G8: bound request size before anything parses it.
    app.use("*", bodyLimit({
        maxSize: 64 * 1024,
        onError: (c) => fail(c as Context<Env>, 413, "PAYLOAD_TOO_LARGE", "Request body is larger than 64 KB"),
    }));

    // G15, G16: an Idempotency-Key is bound to a hash of its request. The same key and body
    // replay the original response; the same key with a different body is a 409.
    app.use("*", createMiddleware<Env>(async (c, next) => {
        if (c.req.method !== "POST") return next();
        const key = c.req.header("Idempotency-Key");
        if (!key) {
            if (c.req.path.endsWith("/v1/payments")) {
                return fail(c, 400, "VALIDATION_FAILED", "Idempotency-Key is required for payments");
            }
            return next();
        }
        if (key.length > 255) return fail(c, 400, "VALIDATION_FAILED", "Idempotency-Key is too long");

        const scope = `${c.req.path}\n${bearer(c) ?? "-"}\n${key}`;
        const requestHash = createHash("sha256").update(await c.req.raw.clone().text()).digest("hex");
        const existing = store.idempotency.get(scope);
        if (existing) {
            if (existing.requestHash !== requestHash) {
                return fail(c, 409, "CONFLICT", "This Idempotency-Key was already used with a different request");
            }
            if (!existing.response) {
                return fail(c, 409, "CONFLICT", "A request with this Idempotency-Key is still in progress");
            }
            return new Response(existing.response.body, {
                status: existing.response.status,
                headers: { "Content-Type": "application/json", "Idempotent-Replayed": "true" },
            });
        }

        const record: IdempotencyRecord = { requestHash };
        store.idempotency.set(scope, record);
        await next();
        if (c.res.status >= 500) {
            // Nothing was committed, so the client may retry with the same key.
            store.idempotency.delete(scope);
        } else {
            record.response = { status: c.res.status, body: await c.res.clone().text() };
        }
    }));

    // G22: when served over TLS, browsers are told to keep using it.
    if (options.hsts) {
        app.use("*", createMiddleware<Env>(async (c, next) => {
            await next();
            c.header("Strict-Transport-Security", "max-age=31536000; includeSubDomains");
        }));
    }

    // G24: client routes answer CORS only for origins a merchant registered. Merchant server
    // routes get no CORS at all, so a browser can't call them.
    const allowedOrigins = new Set(options.merchants.flatMap((m) => m.allowedOrigins));
    const clientCors = cors({
        origin: (origin) => (allowedOrigins.has(origin) ? origin : null),
        allowMethods: ["GET", "POST", "OPTIONS"],
        allowHeaders: ["Authorization", "Content-Type", "Accept", "Idempotency-Key", `${headerPrefix}-Gateway`, `${headerPrefix}-Version`],
        exposeHeaders: ["X-Request-Id", "Idempotent-Replayed"],
        maxAge: 600,
    });
    for (const path of ["/v1/session", "/v1/session/payment", "/v1/validate-merchant", "/v1/payments"]) {
        app.use(path, clientCors);
    }

    // G25: a basic fixed-window limit per credential, or per client address without one.
    const limit = options.rateLimitPerMinute ?? 120;
    const windows = new Map<string, { start: number; count: number }>();
    app.use("*", createMiddleware<Env>(async (c, next) => {
        if (c.req.method === "OPTIONS") return next();
        const who = bearer(c) ?? c.req.header("X-Forwarded-For") ?? "anonymous";
        const minute = Math.floor(now() / 60_000);
        const window = windows.get(who);
        if (!window || window.start !== minute) {
            windows.set(who, { start: minute, count: 1 });
        } else if (++window.count > limit) {
            c.header("Retry-After", String(60 - Math.floor((now() % 60_000) / 1000)));
            return fail(c, 429, "RATE_LIMITED", "Too many requests");
        }
        return next();
    }));

    app.onError((err, c) => {
        console.error(`[mock-gateway] ${c.req.method} ${c.req.path} failed:`, err.message);
        return fail(c, 500, "INTERNAL", "Internal error");
    });
    app.notFound((c) => fail(c, 404, "NOT_FOUND", "Not found"));

    // ---------------------------------------------------------------- merchant server routes

    // G1, G2: only the merchant server, with its secret key, can create an intent and fix its amount.
    app.post("/v1/payment-intents", async (c) => {
        const merchant = merchantFromSecretKey(c);
        if (!merchant) return fail(c, 401, "UNAUTHORIZED", "A valid secret key is required");

        const parsed = paymentIntentRequestSchema.safeParse(await readJson(c));
        if (!parsed.success) return fail(c, 422, "VALIDATION_FAILED", describeIssues(parsed.error.issues));
        const req = parsed.data;

        if (!merchant.allowedOrigins.includes(req.origin)) {
            return fail(c, 422, "VALIDATION_FAILED", "origin is not one of this merchant's allowed origins");
        }

        const createdAt = now();
        const intent: PaymentIntent = {
            id: newId("pi"),
            reference: req.reference,
            total: req.total,
            ...(req.lineItems !== undefined && { lineItems: req.lineItems }),
            ...(req.description !== undefined && { description: req.description }),
            countryCode: req.countryCode,
            origin: req.origin,
            status: "requires_payment",
            createdAt: iso(createdAt),
            expiresAt: iso(createdAt + intentTtlMs),
            ...(req.metadata !== undefined && { metadata: req.metadata }),
        };
        const clientSecret = `${intent.id}_secret_${randomToken()}`;
        store.intents.set(intent.id, { intent, merchantId: merchant.id, clientSecret, clientSecretUsed: false });
        store.clientSecrets.set(clientSecret, intent.id);

        const created: CreatedPaymentIntent = { ...intent, clientSecret };
        return c.json(created, 201);
    });

    // G5: a merchant can only read its own objects.
    app.get("/v1/payment-intents/:id", (c) => {
        const merchant = merchantFromSecretKey(c);
        if (!merchant) return fail(c, 401, "UNAUTHORIZED", "A valid secret key is required");
        const record = store.intents.get(c.req.param("id"));
        if (!record || record.merchantId !== merchant.id) return fail(c, 404, "NOT_FOUND", "No such payment intent");
        return c.json(record.intent);
    });

    // G18: the authoritative status, for fulfilment.
    app.get("/v1/payments/:id", (c) => {
        const merchant = merchantFromSecretKey(c);
        if (!merchant) return fail(c, 401, "UNAUTHORIZED", "A valid secret key is required");
        const record = store.payments.get(c.req.param("id"));
        if (!record || record.merchantId !== merchant.id) return fail(c, 404, "NOT_FOUND", "No such payment");
        return c.json(record.payment);
    });

    // ---------------------------------------------------------------- client SDK routes

    // G3, G4: a short-lived, single-use clientSecret is the only credential a client presents first.
    app.post("/v1/session", (c) => {
        const credential = bearer(c);
        if (credential && bySecretKey.has(credential)) {
            return fail(c, 401, "UNAUTHORIZED", "Secret keys must never be used from a client");
        }
        const intentId = credential ? store.clientSecrets.get(credential) : undefined;
        const record = intentId ? store.intents.get(intentId) : undefined;
        if (!record) return fail(c, 401, "UNAUTHORIZED", "A valid clientSecret is required");

        if (now() >= Date.parse(record.intent.expiresAt)) {
            return fail(c, 403, "SESSION_EXPIRED", "The clientSecret has expired; create a new payment intent");
        }
        if (record.intent.status !== "requires_payment") {
            return fail(c, 409, "CONFLICT", "This payment intent has already been paid or failed");
        }
        const origin = c.req.header("Origin");
        if (origin !== undefined && origin !== record.intent.origin) {
            return fail(c, 403, "FORBIDDEN_ORIGIN", "This payment intent belongs to another origin");
        }
        if (record.clientSecretUsed) {
            return fail(c, 409, "CONFLICT", "This clientSecret has already been used");
        }
        record.clientSecretUsed = true;

        const merchant = must(merchants.get(record.merchantId), "merchant");
        const issuedAt = now();
        const expiresAt = Math.min(issuedAt + sessionTtlMs, Date.parse(record.intent.expiresAt));
        const token = `sess_${randomToken()}`;
        store.sessions.set(token, { token, intentId: record.intent.id, merchantId: merchant.id, origin, expiresAt });

        const { id, reference, total, lineItems, description, countryCode } = record.intent;
        const session: MerchantSession = {
            sessionToken: token,
            appleMerchantId: merchant.appleMerchantId,
            displayName: merchant.displayName,
            supportedNetworks: ["visa", "mastercard", "amex"],
            merchantCapabilities: ["supports3DS"],
            expiresAt: iso(expiresAt),
            environment,
            intent: {
                id,
                reference,
                total,
                ...(lineItems !== undefined && { lineItems }),
                ...(description !== undefined && { description }),
                countryCode,
            },
        };
        return c.json(session);
    });

    // Web only. Returns a stub merchant session; the mock never contacts Apple.
    app.post("/v1/validate-merchant", async (c) => {
        const session = sessionFromBearer(c);
        if ("error" in session) return session.error;
        const merchant = must(merchants.get(session.record.merchantId), "merchant");
        const body = (await readJson(c)) as { validationURL?: unknown; domainName?: unknown };
        if (typeof body.validationURL !== "string" || typeof body.domainName !== "string") {
            return fail(c, 422, "VALIDATION_FAILED", "validationURL and domainName are required");
        }
        // G9: only Apple's validation hosts. A real gateway would present its merchant certificate
        // to this URL, so anything else is an SSRF risk.
        if (!isApplePayValidationUrl(body.validationURL)) {
            return fail(c, 422, "VALIDATION_FAILED", "validationURL is not an Apple Pay merchant validation host");
        }
        // G10: the domain comes from the intent's origin and must be verified for the merchant;
        // the client's claim is only checked against it.
        const intent = must(store.intents.get(session.record.intentId), "intent").intent;
        const domain = new URL(intent.origin).hostname;
        if (body.domainName !== domain || !merchant.domains.includes(domain)) {
            return fail(c, 422, "VALIDATION_FAILED", "domainName is not this payment's verified domain");
        }
        const merchantSession = JSON.stringify({
            mock: true,
            merchantIdentifier: merchant.appleMerchantId,
            displayName: merchant.displayName,
            domainName: domain,
            epochTimestamp: now(),
            expiresAt: now() + 5 * 60_000,
        });
        return c.json({ merchantSession });
    });

    // G2, G12: the amount always comes from the intent; a token for a different amount is refused.
    app.post("/v1/payments", async (c) => {
        const session = sessionFromBearer(c);
        if ("error" in session) return session.error;
        const { record } = session;
        const intentRecord = must(store.intents.get(record.intentId), "intent");
        const intent = intentRecord.intent;

        // A session pays once. A retry of the same request is answered above, from the idempotency record.
        if (store.paymentsBySession.has(record.token)) {
            return fail(c, 409, "CONFLICT", "This session has already been used for a payment");
        }

        const body = (await readJson(c)) as { token?: unknown };
        const token = readMockToken(body.token);
        if (!token.ok) return fail(c, 422, "VALIDATION_FAILED", token.reason);
        if (token.data.amount !== intent.total.amount || token.data.currency !== intent.total.currency) {
            return fail(c, 422, "VALIDATION_FAILED", "The token's amount does not match the payment intent");
        }
        // G17: an Apple Pay token is accepted at most once, whatever session or key carries it.
        if (store.transactionIds.has(token.transactionId)) {
            return fail(c, 409, "CONFLICT", "This Apple Pay token has already been used");
        }
        store.transactionIds.add(token.transactionId);

        const status = OUTCOME_STATUS[token.data.outcome];
        const payment: PaymentResponse = {
            id: newId("pay"),
            intentId: intent.id,
            status,
            reference: intent.reference,
            total: intent.total,
            createdAt: iso(now()),
            ...(status === "AUTHORIZED" && { authorizationCode: randomToken(4).toUpperCase() }),
            ...(status === "DECLINED" && { declineReason: "Mock decline" }),
            environment,
        };
        store.payments.set(payment.id, { payment, merchantId: record.merchantId, sessionToken: record.token });
        store.paymentsBySession.set(record.token, payment.id);
        intent.status = INTENT_STATUS[status];
        intent.paymentId = payment.id;

        await sendWebhook(record.merchantId, payment);
        return c.json(payment);
    });

    // G18: lets a client that lost the response find out what happened, without paying again.
    // Allowed after expiry, since a timeout can outlast the session; it is read-only and scoped.
    app.get("/v1/session/payment", (c) => {
        const credential = bearer(c);
        const record = credential ? store.sessions.get(credential) : undefined;
        if (!record) return fail(c, 401, "UNAUTHORIZED", "A valid session token is required");
        const paymentId = store.paymentsBySession.get(record.token);
        if (!paymentId) return fail(c, 404, "NOT_FOUND", "No payment has been made with this session");
        return c.json(must(store.payments.get(paymentId), "payment").payment);
    });

    // ---------------------------------------------------------------- helpers

    function merchantFromSecretKey(c: Context<Env>): MockMerchant | undefined {
        const credential = bearer(c);
        return credential ? bySecretKey.get(credential) : undefined;
    }

    function sessionFromBearer(c: Context<Env>): { record: SessionRecord } | { error: Response } {
        const credential = bearer(c);
        const record = credential ? store.sessions.get(credential) : undefined;
        if (!record) return { error: fail(c, 401, "UNAUTHORIZED", "A valid session token is required") };
        if (now() >= record.expiresAt) {
            return { error: fail(c, 403, "SESSION_EXPIRED", "The session has expired; start the payment again") };
        }
        const origin = c.req.header("Origin");
        if (origin !== undefined && record.origin !== undefined && origin !== record.origin) {
            return { error: fail(c, 403, "FORBIDDEN_ORIGIN", "This session belongs to another origin") };
        }
        return { record };
    }

    // G19: webhooks are signed over the timestamp and the exact body.
    async function sendWebhook(merchantId: string, payment: PaymentResponse) {
        const merchant = must(merchants.get(merchantId), "merchant");
        const event: WebhookEvent<PaymentResponse> = {
            id: newId("evt"),
            type: `payment.${payment.status.toLowerCase()}`,
            createdAt: iso(now()),
            data: payment,
        };
        const body = JSON.stringify(event);
        const headers = {
            "Content-Type": "application/json",
            [`${headerPrefix}-Signature`]: signWebhookPayload(merchant.webhookSecret, body, Math.floor(now() / 1000)),
        };
        store.webhooks.push({ merchantId, body, headers, event });
        if (merchant.webhookUrl) {
            try {
                await deliver(merchant.webhookUrl, body, headers);
            } catch (err) {
                console.error(`[mock-gateway] webhook delivery to ${merchant.webhookUrl} failed:`, (err as Error).message);
            }
        }
    }

    return { app, store, merchants: options.merchants };
}

export type MockGateway = ReturnType<typeof createMockGateway>;

/** Internal records always point at each other; a missing one is a bug, reported as a 500. */
function must<T>(value: T | undefined, what: string): T {
    if (value === undefined) throw new Error(`Mock gateway state is inconsistent: no ${what}`);
    return value;
}

function bearer(c: Context): string | undefined {
    const header = c.req.header("Authorization");
    const match = header?.match(/^Bearer (\S+)$/);
    return match?.[1];
}

async function readJson(c: Context): Promise<unknown> {
    try {
        return await c.req.json();
    } catch {
        return {};
    }
}

function fail(c: Context<Env>, status: number, code: string, message: string): Response {
    return c.json({ code, message, requestId: c.get("requestId") }, status as 400);
}

function describeIssues(issues: readonly { path: readonly PropertyKey[]; message: string }[]): string {
    return issues.map((i) => `${i.path.map(String).join(".")}: ${i.message}`).join("; ");
}

function iso(ms: number): string {
    return new Date(ms).toISOString();
}
