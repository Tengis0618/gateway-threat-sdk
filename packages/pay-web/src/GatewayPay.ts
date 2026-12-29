import {
    HttpClient,
    authorizeOptionsSchema,
    merchantSessionSchema,
    merchantValidationSchema,
    paymentResponseSchema,
    validate,
    validateResponse,
    isApplePayValidationUrl,
    GatewayError,
    ErrorCode,
    isSuccessfulPayment,
    type AuthorizeOptions,
    type Environment,
    type MerchantSession,
    type PaymentIntentSummary,
    type PaymentResponse,
} from "@sudoblessed/gateway-pay-core";

import { canMakeApplePayments } from "./applepay/canMakePayments";
import { buildApplePayRequest } from "./applepay/request";

export interface GatewayPayOptions {
    environment: Environment;
    baseUrl: string;
    domainName?: string;
    headerPrefix?: string;
    /** Replaces the global fetch, e.g. for tests. */
    fetch?: typeof fetch;
    /** Current time in milliseconds, for tests. */
    now?: () => number;
}

const APPLE_PAY_VERSION = 14;

/**
 * A payment that is ready to present. Create it with `preparePayment()` before the customer
 * clicks, then pass it to `authorize()` from the click handler.
 *
 * The session token lives in a private field, so it can't leak through JSON.stringify or logs.
 */
export class PreparedPayment {
    readonly #session: MerchantSession;
    readonly #options: AuthorizeOptions;
    readonly #idempotencyKey: string;
    #used = false;

    /** @internal */
    constructor(session: MerchantSession, options: AuthorizeOptions) {
        this.#session = session;
        this.#options = options;
        this.#idempotencyKey = options.idempotencyKey ?? crypto.randomUUID();
    }

    /** The amount, reference and items the gateway fixed for this payment. */
    get intent(): PaymentIntentSummary {
        return this.#session.intent;
    }

    get expiresAt(): string {
        return this.#session.expiresAt;
    }

    /** @internal */
    claim(): { session: MerchantSession; options: AuthorizeOptions; idempotencyKey: string } {
        if (this.#used) {
            throw new GatewayError(ErrorCode.Conflict, "This prepared payment has already been used; prepare a new one");
        }
        this.#used = true;
        return { session: this.#session, options: this.#options, idempotencyKey: this.#idempotencyKey };
    }

    toJSON() {
        return { intent: this.intent, expiresAt: this.expiresAt };
    }
}

export class GatewayPay {
    private readonly http: HttpClient;
    private readonly domainName: string;
    private readonly now: () => number;
    private active = false;

    constructor(private readonly opts: GatewayPayOptions) {
        this.http = new HttpClient({
            environment: opts.environment,
            baseUrl: opts.baseUrl,
            ...(opts.headerPrefix !== undefined && { headerPrefix: opts.headerPrefix }),
            ...(opts.fetch !== undefined && { fetchImpl: opts.fetch }),
        });
        this.domainName = opts.domainName ?? window.location.hostname;
        this.now = opts.now ?? Date.now;
    }

    private isExpired(session: MerchantSession): boolean {
        return this.now() >= Date.parse(session.expiresAt);
    }

    //return true if apple pay available in this browser
    canMakePayments(): boolean {
        return canMakeApplePayments();
    }

    /**
     * Exchanges the single-use clientSecret from your server for a short-lived session.
     * Call it before the customer clicks: Safari only allows the Apple Pay sheet to open
     * directly inside a click handler, with no network call first.
     */
    async preparePayment(input: AuthorizeOptions): Promise<PreparedPayment> {
        const options = validate(authorizeOptionsSchema, input) as AuthorizeOptions;
        const raw = await this.http.request<unknown>({
            method: "POST",
            path: "/v1/session",
            credential: options.clientSecret,
        });
        const session = validateResponse(merchantSessionSchema, raw, "session") as MerchantSession;
        // A sandbox SDK talking to a production gateway (or the reverse) is a configuration error.
        if (session.environment !== this.opts.environment) {
            throw new GatewayError(
                ErrorCode.ValidationFailed,
                `The gateway is a ${session.environment} gateway, but the SDK is configured for ${this.opts.environment}`,
            );
        }
        return new PreparedPayment(session, options);
    }

    /**
     * Presents the Apple Pay sheet and resolves with the gateway's response once the
     * merchant validation → payment authorisation → backend processing flow completes.
     *
     * Call it directly from a click handler. Always check `response.status`; fulfil orders
     * only from your server's webhook or payment lookup.
     */
    authorize(prepared: PreparedPayment): Promise<PaymentResponse> {
        // Everything up to `new ApplePaySession` must run synchronously inside the click.
        if (this.active) {
            return Promise.reject(new GatewayError(ErrorCode.PaymentInProgress, "A payment is already in progress"));
        }
        if (!this.canMakePayments()) {
            return Promise.reject(new GatewayError(ErrorCode.ApplePayUnavailable, "Apple Pay is not available in this browser"));
        }

        let claimed: ReturnType<PreparedPayment["claim"]>;
        let apSession: ApplePaySession;
        try {
            claimed = prepared.claim();
            if (this.isExpired(claimed.session)) {
                throw new GatewayError(ErrorCode.SessionExpired, "The prepared payment has expired; prepare a new one");
            }
            apSession = new (applePaySession())(APPLE_PAY_VERSION, buildApplePayRequest(claimed.session, claimed.options));
        } catch (err) {
            return Promise.reject(toError(err));
        }

        this.active = true;
        return this.run(apSession, claimed).finally(() => {
            this.active = false;
        });
    }

    private run(
        apSession: ApplePaySession,
        { session, idempotencyKey }: ReturnType<PreparedPayment["claim"]>,
    ): Promise<PaymentResponse> {
        return new Promise<PaymentResponse>((resolve, reject) => {
            //apple validate merchant -> proxy to backend
            apSession.onvalidatemerchant = (event: ApplePayJS.ApplePayValidateMerchantEvent) => {
                // Errors are handled inside; Apple Pay's callbacks can't await.
                void (async () => {
                    try {
                        // Only forward Apple's own validation hosts; the gateway checks again.
                        if (!isApplePayValidationUrl(event.validationURL)) {
                            throw new GatewayError(ErrorCode.ValidationFailed, "The merchant validation URL is not an Apple Pay host");
                        }
                        const raw = await this.http.request<unknown>({
                            method: "POST",
                            path: "/v1/validate-merchant",
                            credential: session.sessionToken,
                            body: {
                                validationURL: event.validationURL,
                                domainName: this.domainName,
                                displayName: session.displayName,
                            },
                        });
                        const validation = validateResponse(merchantValidationSchema, raw, "merchant session");
                        apSession.completeMerchantValidation(JSON.parse(validation.merchantSession));
                    } catch (err) {
                        apSession.abort();
                        reject(toError(err));
                    }
                })();
            };

            apSession.onpaymentauthorized = (event: ApplePayJS.ApplePayPaymentAuthorizedEvent) => {
                void (async () => {
                    try {
                        // The sheet can stay open past the session's expiry; don't send an expired session.
                        if (this.isExpired(session)) {
                            throw new GatewayError(ErrorCode.SessionExpired, "The payment session expired; start again");
                        }
                        const raw = await this.submitPayment(session, event.payment.token, idempotencyKey);
                        const response = validateResponse(paymentResponseSchema, raw, "payment") as PaymentResponse;
                        // A payment for another intent is never reported as this one.
                        if (response.intentId !== session.intent.id) {
                            throw new GatewayError(ErrorCode.Internal, "The gateway returned a payment for a different intent");
                        }

                        apSession.completePayment({
                            status: isSuccessfulPayment(response.status)
                                ? applePaySession().STATUS_SUCCESS
                                : applePaySession().STATUS_FAILURE,
                        });
                        resolve(response);
                    } catch (err) {
                        apSession.completePayment({ status: applePaySession().STATUS_FAILURE });
                        reject(toError(err));
                    }
                })();
            };

            apSession.oncancel = () => {
                reject(new GatewayError(ErrorCode.UserCancelled, "User cancelled"));
            };

            apSession.begin();
        });
    }

    /**
     * Sends the token once, with one Idempotency-Key across retries. If every attempt loses its
     * connection, the payment may still have been made, so ask the gateway before reporting a result.
     */
    private async submitPayment(session: MerchantSession, token: unknown, idempotencyKey: string): Promise<unknown> {
        try {
            return await this.http.request<unknown>({
                method: "POST",
                path: "/v1/payments",
                credential: session.sessionToken,
                body: { token },
                idempotencyKey,
            });
        } catch (err) {
            const lostConnection =
                err instanceof GatewayError && (err.code === ErrorCode.NetworkError || err.code === ErrorCode.Timeout);
            if (!lostConnection) throw err;
            try {
                return await this.http.request<unknown>({
                    method: "GET",
                    path: "/v1/session/payment",
                    credential: session.sessionToken,
                });
            } catch (lookupErr) {
                // 404: the gateway has no payment for this session, so nothing was charged.
                if (lookupErr instanceof GatewayError && lookupErr.httpStatus === 404) throw err;
                throw new GatewayError(
                    ErrorCode.StatusUnknown,
                    "The payment's outcome is unknown. Check the order status with your server before retrying.",
                    undefined,
                    undefined,
                    err,
                );
            }
        }
    }
}

/** Promise rejections are always Errors; anything else is wrapped, keeping the original as the cause. */
/**
 * Apple's `ApplePaySession` class from the page. Read through a local type so the published
 * declarations don't change the global `Window` type, which would clash with `@types/applepayjs`.
 */
function applePaySession(): typeof ApplePaySession {
    return (window as unknown as { ApplePaySession: typeof ApplePaySession }).ApplePaySession;
}

function toError(err: unknown): Error {
    return err instanceof Error ? err : new GatewayError(ErrorCode.Internal, "Unexpected error", undefined, undefined, err);
}
