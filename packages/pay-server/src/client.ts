import {
    HttpClient,
    paymentIntentRequestSchema,
    validate,
    type CreatedPaymentIntent,
    type PaymentIntent,
    type PaymentIntentRequest,
    type PaymentResponse,
} from "@sudoblessed/gateway-pay-core";

export interface GatewayServerClientOptions {
    baseUrl: string;
    /** The merchant secret key. Keep it on the server; never send it to a browser or app. */
    secretKey: string;
    headerPrefix?: string;
    fetch?: typeof fetch;
    timeoutMs?: number;
}

/** Server-to-server calls a merchant backend makes to the gateway. */
export class GatewayServerClient {
    private readonly http: HttpClient;
    private readonly secretKey: string;

    constructor(opts: GatewayServerClientOptions) {
        if (!opts.secretKey) throw new Error("secretKey is required");
        this.secretKey = opts.secretKey;
        this.http = new HttpClient({
            environment: "sandbox",
            baseUrl: opts.baseUrl,
            ...(opts.headerPrefix !== undefined && { headerPrefix: opts.headerPrefix }),
            ...(opts.fetch !== undefined && { fetchImpl: opts.fetch }),
            ...(opts.timeoutMs !== undefined && { timeoutMs: opts.timeoutMs }),
        });
    }

    /**
     * Creates an intent with a fixed amount. Give the returned `clientSecret` to the client SDK.
     * Always build `total` from your own prices, never from values the browser sent.
     */
    createPaymentIntent(
        request: PaymentIntentRequest,
        options: { idempotencyKey?: string } = {},
    ): Promise<CreatedPaymentIntent> {
        const body = validate(paymentIntentRequestSchema, request);
        return this.http.request<CreatedPaymentIntent>({
            method: "POST",
            path: "/v1/payment-intents",
            body,
            credential: this.secretKey,
            ...(options.idempotencyKey !== undefined && { idempotencyKey: options.idempotencyKey }),
        });
    }

    retrievePaymentIntent(id: string): Promise<PaymentIntent> {
        return this.http.request<PaymentIntent>({
            method: "GET",
            path: `/v1/payment-intents/${encodeURIComponent(id)}`,
            credential: this.secretKey,
        });
    }

    /** The authoritative payment status. Fulfil orders from this or a verified webhook only. */
    retrievePayment(id: string): Promise<PaymentResponse> {
        return this.http.request<PaymentResponse>({
            method: "GET",
            path: `/v1/payments/${encodeURIComponent(id)}`,
            credential: this.secretKey,
        });
    }
}
