import {z} from "zod";

export const moneySchema = z.object({
    currency: z.string().regex(/^[A-Z]{3}$/, "must be a 3-letter ISO 4217 code"),
    amount: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER)
})

export const lineItemsSchema = z.object({
    label: z.string().min(1).max(120),
    amount: z.number().int().min(-Number.MAX_SAFE_INTEGER).max(Number.MAX_SAFE_INTEGER),
    type: z.enum(["final", "pending"]).optional()
})

export const contactFieldSchema = z.enum(["postalAddress", "name", "phoneNumber", "emailAddress"]);

export const paymentNetworkSchema = z.enum(["visa", "mastercard", "amex", "discover", "interac", "jcb", "unionpay", "mada", "elo"]);

const countryCodeSchema = z.string().regex(/^[A-Z]{2}$/, "must be a 2-letter ISO 3166 code");

export const LIMITS = {
    lineItems: 50,
    metadataKeys: 20,
    metadataKeyLength: 40,
    metadataValueLength: 500,
    credentialLength: 256,
    networks: 32,
    networkNameLength: 32,
    merchantCapabilities: 4,
} as const;

const metadataSchema = z
    .record(z.string(), z.string().max(LIMITS.metadataValueLength))
    .refine((m) => Object.keys(m).length <= LIMITS.metadataKeys, `at most ${LIMITS.metadataKeys} keys`)
    .refine((m) => Object.keys(m).every((k) => k.length > 0 && k.length <= LIMITS.metadataKeyLength), `keys must be 1-${LIMITS.metadataKeyLength} characters`);

/** Line items must add up to the total, so the sheet can't show one amount and charge another. */
function lineItemsMatchTotal(value: { total: { amount: number }; lineItems?: { amount: number }[] | undefined }): boolean {
    if (!value.lineItems || value.lineItems.length === 0) return true;
    return value.lineItems.reduce((sum, item) => sum + item.amount, 0) === value.total.amount;
}
const lineItemsMessage = { error: "line items must add up to the total", path: ["lineItems"] };

const lineItemsArraySchema = z.array(lineItemsSchema).max(LIMITS.lineItems);

/** Merchant server → gateway. */
export const paymentIntentRequestSchema = z.object({
    reference: z.string().min(1).max(64),
    total: moneySchema,
    lineItems: lineItemsArraySchema.optional(),
    description: z.string().max(280).optional(),
    countryCode: countryCodeSchema,
    origin: z.url().max(2048),
    metadata: metadataSchema.optional()
}).refine(lineItemsMatchTotal, lineItemsMessage)

/** A credential the SDK forwards as a Bearer token: no whitespace or separators. */
const credentialSchema = z.string().min(1).max(LIMITS.credentialLength).regex(/^[A-Za-z0-9_\-.]+$/, "is not a valid credential");

/** Client SDK input. */
export const authorizeOptionsSchema = z.object({
    clientSecret: credentialSchema,
    idempotencyKey: z.uuid().optional(),
    supportedNetworks: z.array(paymentNetworkSchema).max(paymentNetworkSchema.options.length).optional(),
    supportedCountries: z.array(countryCodeSchema).max(250).optional(),
    requiredBillingContactFields: z.array(contactFieldSchema).max(4).optional(),
    requiredShippingContactFields: z.array(contactFieldSchema).max(4).optional(),
})

const environmentSchema = z.enum(["sandbox", "production"]);

export const paymentIntentSummarySchema = z.object({
    id: z.string().min(1),
    reference: z.string().min(1).max(64),
    total: moneySchema,
    lineItems: lineItemsArraySchema.optional(),
    description: z.string().max(280).optional(),
    countryCode: countryCodeSchema,
}).refine(lineItemsMatchTotal, lineItemsMessage)

/** Gateway → client, from POST /v1/session. */
export const merchantSessionSchema = z.object({
    sessionToken: credentialSchema,
    appleMerchantId: z.string().min(1),
    displayName: z.string().min(1).max(128),
    supportedNetworks: z.array(z.string().max(LIMITS.networkNameLength)).min(1).max(LIMITS.networks),
    merchantCapabilities: z.array(z.enum(["supports3DS", "supportsCredit", "supportsDebit", "supportsEMV"])).max(LIMITS.merchantCapabilities),
    expiresAt: z.iso.datetime({ offset: true }),
    environment: environmentSchema,
    intent: paymentIntentSummarySchema,
})

/** Gateway → client, from POST /v1/payments. */
export const paymentResponseSchema = z.object({
    id: z.string().min(1),
    intentId: z.string().min(1),
    status: z.enum(["AUTHORIZED", "CAPTURED", "FAILED", "DECLINED", "PENDING"]),
    reference: z.string(),
    total: moneySchema,
    createdAt: z.iso.datetime({ offset: true }),
    authorizationCode: z.string().optional(),
    declineReason: z.string().optional(),
    environment: environmentSchema,
})

/** Gateway → client, from POST /v1/validate-merchant. */
export const merchantValidationSchema = z.object({
    merchantSession: z.string().min(1),
})

export type paymentIntentRequestInput = z.input<typeof paymentIntentRequestSchema>;
export type authorizeOptionsInput = z.input<typeof authorizeOptionsSchema>;
