import type { Environment } from "./environment";
import type { PaymentIntentSummary } from "./payment";

/** Returned by POST /v1/session in exchange for a clientSecret. */
export interface MerchantSession {
    sessionToken: string; //short-lived, used by the SDK for the rest of the payment
    appleMerchantId: string;
    displayName: string;
    supportedNetworks: string[];
    merchantCapabilities: ApplePayCapability[];
    expiresAt: string;
    environment: Environment;
    intent: PaymentIntentSummary;
}

export type ApplePayCapability = | "supports3DS" | "supportsCredit" | "supportsDebit" | "supportsEMV";

export interface ApplePayMerchantSession {
    merchantSession: string; //returned to apple to complete merchant validation
}

/** Body of a webhook the gateway sends to the merchant server. */
export interface WebhookEvent<T = unknown> {
    id: string;
    type: string;
    createdAt: string;
    data: T;
}
