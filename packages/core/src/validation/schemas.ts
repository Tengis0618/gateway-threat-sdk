import {z} from "zod";

export const moneySchema = z.object({
    currency: z.string().length(3),
    amount: z.number().int().nonnegative()
})

export const lineItemsSchema = z.object({
    label: z.string().min(1).max(120),
    amount: z.number().int(),
    type: z.enum(["final", "pending"]).optional()
})

export const contactFieldSchema = z.enum(["postalAddress", "name", "phoneNumber", "emailAddress"]);

export const paymentNetworkSchema = z.enum(["visa", "mastercard", "amex", "discover", "interac", "jcb", "unionpay", "mada", "elo"]);

/** Merchant server → gateway. */
export const paymentIntentRequestSchema = z.object({
    reference: z.string().min(1).max(64),
    total: moneySchema,
    lineItems: z.array(lineItemsSchema).optional(),
    description: z.string().max(280).optional(),
    countryCode: z.string().length(2),
    origin: z.string().url(),
    metadata: z.record(z.string()).optional()
})

/** Client SDK input. */
export const authorizeOptionsSchema = z.object({
    clientSecret: z.string().min(1).max(256),
    idempotencyKey: z.string().uuid().optional(),
    supportedNetworks: z.array(paymentNetworkSchema).optional(),
    supportedCountries: z.array(z.string().length(2)).optional(),
    requiredBillingContactFields: z.array(contactFieldSchema).optional(),
    requiredShippingContactFields: z.array(contactFieldSchema).optional(),
})

export type paymentIntentRequestInput = z.input<typeof paymentIntentRequestSchema>;
export type authorizeOptionsInput = z.input<typeof authorizeOptionsSchema>;
