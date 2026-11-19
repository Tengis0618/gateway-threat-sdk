import { type AuthorizeOptions, type MerchantSession, type ContactField, GatewayError, ErrorCode, formatMinorUnits } from "@gateway/pay-core";

const CONTACT_FIELD_MAP: Record<ContactField, ApplePayJS.ApplePayContactField> = {
    postalAddress: "postalAddress",
    name: "name",
    phoneNumber: "phone",
    emailAddress: "email",
}

const toApplePayContactFields = (
    fields: ContactField[] | undefined,
): ApplePayJS.ApplePayContactField[] | undefined => fields?.map((f) => CONTACT_FIELD_MAP[f]);

// Keys are the SDK's PaymentNetwork values; values are Apple Pay JS network names.
export const APPLE_PAY_NETWORK_MAP: Record<string, string> = {
    visa: "visa",
    mastercard: "masterCard",
    amex: "amex",
    discover: "discover",
    interac: "interac",
    jcb: "JCB",
    unionpay: "chinaUnionPay",
    mada: "mada",
    elo: "elo",
}

export const toApplePayNetwork = (network: string): string => APPLE_PAY_NETWORK_MAP[network] ?? network;

/**
 * Builds the Apple Pay request from the gateway session. Amounts, currency and line items
 * come only from the intent the merchant server created, never from the client.
 */
export function buildApplePayRequest(session: MerchantSession, options: AuthorizeOptions): ApplePayJS.ApplePayPaymentRequest {
    const { intent } = session;
    const rawNetworks = options.supportedNetworks?.length ? options.supportedNetworks : session.supportedNetworks;
    const capabilities = session.merchantCapabilities?.length ? session.merchantCapabilities : (["supports3DS"] as ApplePayJS.ApplePayMerchantCapability[])

    if (!rawNetworks || rawNetworks.length === 0) {
        throw new GatewayError(ErrorCode.ApplePayUnavailable, "No supported networks")
    }

    return {
        countryCode: intent.countryCode,
        currencyCode: intent.total.currency,
        merchantCapabilities: capabilities,
        supportedNetworks: rawNetworks.map(toApplePayNetwork),
        ...(options.supportedCountries !== undefined && { supportedCountries: options.supportedCountries }),
        total: {
            label: session.displayName,
            amount: formatMinorUnits(intent.total.amount, intent.total.currency),
            type: "final",
        },
        ...(intent.lineItems !== undefined && {
            lineItems: intent.lineItems.map((li) => ({
                label: li.label,
                amount: formatMinorUnits(li.amount, intent.total.currency),
                type: li.type ?? "final",
            })),
        }),
        ...(options.requiredBillingContactFields !== undefined && {
            requiredBillingContactFields: toApplePayContactFields(options.requiredBillingContactFields),
        }),
        ...(options.requiredShippingContactFields !== undefined && {
            requiredShippingContactFields: toApplePayContactFields(options.requiredShippingContactFields),
        }),
    }
}
